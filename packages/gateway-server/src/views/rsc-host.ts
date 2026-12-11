import { readdir, readFile } from 'node:fs/promises'
import { frontNavigationService, type PageResponse, type ViewSlot, type ViewTarget } from '@9z/gateway-shared'
import type { HttpService } from '@ainess/http'
import type { RscRenderStream } from '@ainess/rsc'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { createMicroRscRenderer } from '@ainess/rsc/micro'
import { startRscArtifactWorker } from '@ainess/rsc/worker'
import { mountRscHostRenderer, type RscHostPageOptions, type RscHostRenderer } from '@ainess/rsc-host'
import type { Context } from '@deepseek-ai/cordis'
import type { GatewayViewMount } from '../app.js'
import type { HomePageInput } from './home-page.js'
import { withViewport } from './layout.js'
import { homeEntryId, readRscMounts } from './rsc-mounts.js'

const clientPath = '/-/rsc/client'
const assetsPath = '/-/rsc/assets'
const browserDirectory = new URL('../browser/', import.meta.url)
export const pageClient = {
  clientEntry: `${clientPath}/entry.mjs`,
  importMap: {
    imports: {
      react: `${clientPath}/react.mjs`,
      'react-dom': `${clientPath}/react-dom.mjs`,
      'react-dom/client': `${clientPath}/react-dom-client.mjs`,
      'react/jsx-runtime': `${clientPath}/jsx-runtime.mjs`,
      'react/jsx-dev-runtime': `${clientPath}/jsx-dev-runtime.mjs`,
    },
  },
} satisfies Pick<RscHostPageOptions, 'clientEntry' | 'importMap'>

function buildKey(target: Pick<ViewTarget, 'moduleId' | 'buildId'>): string {
  return JSON.stringify([target.moduleId, target.buildId])
}

function toRenderSlot({ target, input, context }: ViewSlot) {
  return { target, input: input ?? null, context: context ?? null }
}

type OpenPageStream = (signal?: AbortSignal) => Promise<RscRenderStream>
type GatewayPage = Pick<Extract<PageResponse, { stream: RscRenderStream }>, 'target' | 'title'> &
  ({ stream: RscRenderStream } | { openStream: OpenPageStream }) & {
    readonly lang?: string
    readonly fragments?: readonly ViewSlot[]
  }

const localStreams = new WeakMap<object, { open?: OpenPageStream }>()

function takePageStream(context: unknown, signal?: AbortSignal) {
  if (context === null || typeof context !== 'object') return
  const pending = localStreams.get(context)
  if (!pending) return
  const { open } = pending
  if (!open) throw new Error('Page stream has already been consumed or closed')
  pending.open = undefined
  return open(signal)
}

async function mountBrowserAssets(ctx: Context, http: Pick<HttpService, 'routeLiteral'>) {
  const files = await readdir(browserDirectory)
  for (const file of files) {
    const type = file.endsWith('.mjs') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : undefined
    if (type === undefined) continue
    const contents = await readFile(new URL(file, browserDirectory))
    ctx.effect(() =>
      http.routeLiteral('GET', `${clientPath}/${file}`, request => {
        request.type = type
        request.set('Cache-Control', 'no-cache')
        request.body = contents
      }),
    )
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly gatewayView: {
      readonly viewMounts: ReadonlyMap<string, GatewayViewMount>
      supports(target: ViewTarget, service: string): boolean
      prepareHome(input: HomePageInput): { target: ViewTarget; openStream: OpenPageStream }
      renderStream(
        request: Parameters<RscHostRenderer['renderPage']>[0],
        response: GatewayPage,
        page: RscHostPageOptions,
      ): Promise<void>
    }
  }
}

export function gatewayWeb(viewMounts: readonly GatewayViewMount[]) {
  return {
    name: 'gateway-web',
    inject: ['http', 'micro'],
    async apply(ctx: Context) {
      const { http, micro } = ctx
      const allowed = new Map<string, { service: string; entries: ReadonlySet<string> }>()
      const mounts = await readRscMounts()
      const artifacts = await Promise.all(
        mounts.map(async mount => ({ ...mount, artifact: await openRscArtifact(mount.directory) })),
      )
      const home = artifacts.find(
        ({ service, artifact }) =>
          service === frontNavigationService && artifact.manifest.moduleId === frontNavigationService,
      )
      if (!home?.artifact.manifest.entries.includes(homeEntryId)) {
        throw new TypeError('Expected a mounted RSC artifact providing the Gateway homepage')
      }
      const homeWorker = await startRscArtifactWorker(home.artifact)
      ctx.effect(() => () => homeWorker.close())
      const { manifest } = home.artifact
      const homeTarget = { moduleId: manifest.moduleId, buildId: manifest.buildId, entryId: homeEntryId }

      const builds = artifacts.map(({ service, directory, artifact }) => {
        const isLocal = artifact === home.artifact
        if (!isLocal) {
          allowed.set(buildKey(artifact.manifest), { service, entries: new Set(artifact.manifest.entries) })
        }
        const renderer = isLocal
          ? homeWorker
          : createMicroRscRenderer(micro, {
              service,
              timeoutMs: false,
              firstResponseTimeoutMs: 5_000,
              readIdleTimeoutMs: 30_000,
            })
        return {
          directory,
          artifact,
          renderer: {
            async render(request: Parameters<typeof renderer.render>[0]) {
              return takePageStream(request.context, request.signal) ?? renderer.render(request)
            },
          },
        }
      })
      const supports = (target: ViewTarget, service: string) => {
        const build = allowed.get(buildKey(target))
        return build?.service === service && build.entries.has(target.entryId)
      }

      await mountBrowserAssets(ctx, http)
      const host = await mountRscHostRenderer(http, { builds, assetsPath })
      ctx.effect(() => () => host.close())

      ctx.provide('gatewayView', {
        viewMounts: new Map(viewMounts.map(mount => [mount.namespace, mount])),
        supports,
        prepareHome(input) {
          return {
            target: homeTarget,
            openStream: signal =>
              homeWorker.render({ target: homeTarget, identifierPrefix: '0', input, context: null, signal }),
          }
        },
        async renderStream(request, response, page) {
          const { target, title, lang, fragments = [] } = response
          const context = {}
          let opening = 'stream' in response ? Promise.resolve(response.stream) : undefined
          const openStream = 'openStream' in response ? response.openStream : () => Promise.resolve(response.stream)
          let closing: Promise<void> | undefined
          const close = () => {
            pending.open = undefined
            closing ??=
              opening?.then(
                stream => stream.close(),
                () => {},
              ) ?? Promise.resolve()
            return closing
          }
          const pending: { open?: OpenPageStream } = {
            async open(signal) {
              opening ??= openStream(signal)
              const stream = await opening
              return { flight: stream.flight, close }
            },
          }
          localStreams.set(context, pending)
          const closeOnResponse = () => close().catch(error => ctx.logger.warn('Failed to close page stream', error))
          if (request.res.destroyed) return close()
          request.res.once('close', closeOnResponse)
          try {
            await host.renderPage(
              request,
              { title, lang, slots: [{ target, input: null, context }, ...fragments.map(toRenderSlot)] },
              { ...page, layout: withViewport(page.layout) },
            )
          } catch (error) {
            request.res.off('close', closeOnResponse)
            await closeOnResponse()
            throw error
          }
        },
      })
    },
  }
}
