import { mkdir, readdir, readFile, realpath } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gatewayService, type PageResponse, type ViewSlot, type ViewTarget } from '@9z/gateway-shared'
import { loadPublishedRscBuild } from '@9z/rsc-shared'
import type { BuildIdentity } from '@9z/rsc-shared/artifacts'
import { createRscResolver } from '@9z/rsc-shared/resolver'
import { SiteIcon } from '@9z/ui-shared/site-icon'
import type { HttpService } from '@ainess/http'
import type { RscRenderer, RscRenderStream } from '@ainess/rsc'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { startRscArtifactWorker } from '@ainess/rsc/worker'
import { mountRscHostRenderer, type RscHostPageOptions, type RscHostRenderer } from '@ainess/rsc-host'
import { waitForSignal } from '@ainess/runtime/abort'
import type { Context } from '@deepseek-ai/cordis'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { GatewayViewMount } from '../app.js'
import type { HomePageInput } from './home-page.js'
import { homeEntryId, homePublicationFile } from './home-publication.js'
import { withPageMetadata } from './layout.js'

const clientPath = '/-/rsc/client'
const assetsPath = '/-/rsc/assets'
const iconHref = `data:image/svg+xml,${encodeURIComponent(renderToStaticMarkup(createElement(SiteIcon)))}`
const browserDirectory = new URL('../browser/', import.meta.url)
export const pageClient = {
  clientEntry: `${clientPath}/entry.js`,
  importMap: {
    imports: {
      react: `${clientPath}/react.js`,
      'react-dom': `${clientPath}/react-dom.js`,
      'react-dom/client': `${clientPath}/react-dom-client.js`,
      'react/jsx-runtime': `${clientPath}/jsx-runtime.js`,
      'react/jsx-dev-runtime': `${clientPath}/jsx-dev-runtime.js`,
    },
  },
} satisfies Pick<RscHostPageOptions, 'clientEntry' | 'importMap'>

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

async function providerBuilds(ctx: Context) {
  const directory = join(homedir(), '.registry/cache/personal-website/rsc')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const cacheUrl = pathToFileURL((await realpath(directory)) + sep).href
  // Cached SSR modules live outside node_modules. Share the host's React instance even after an npm upgrade.
  ctx.effect(() => {
    const hooks = registerHooks({
      resolve(specifier, context, next) {
        if (context.parentURL?.startsWith(cacheUrl) && /^react(?:-dom)?(?:\/|$)/u.test(specifier)) {
          return { shortCircuit: true, url: import.meta.resolve(specifier) }
        }
        return next(specifier, context)
      },
    })
    return () => hooks.deregister()
  })
  const remote = createRscResolver({ directory, discovery: ctx.registryClient.discovery })
  ctx.effect(() => () => remote.close())
  return async function resolve(target: BuildIdentity) {
    if (target.moduleId === gatewayService) return
    const artifact = await remote.resolve(target)
    if (!artifact) return
    return {
      directory: artifact.root,
      artifact,
      renderer: {
        async render(request: Parameters<RscRenderer['render']>[0]) {
          return takePageStream(request.context, request.signal) ?? remote.renderer(target).render(request)
        },
      },
    }
  }
}

async function mountBrowserAssets(ctx: Context, http: Pick<HttpService, 'routeLiteral'>) {
  const files = await readdir(browserDirectory)
  for (const file of files) {
    const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : undefined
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
      supports(target: ViewTarget, service: string, signal?: AbortSignal): Promise<boolean>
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
    inject: ['http', 'registryClient'],
    async apply(ctx: Context) {
      const { http } = ctx
      const home = await loadPublishedRscBuild(homePublicationFile, openRscArtifact, {
        service: gatewayService,
        entryId: homeEntryId,
      })
      const { manifest } = home
      const homeWorker = await startRscArtifactWorker(home)
      ctx.effect(() => () => homeWorker.close())
      const homeTarget = { moduleId: manifest.moduleId, buildId: manifest.buildId, entryId: homeEntryId }
      const lifetime = new AbortController()
      ctx.effect(() => () => lifetime.abort())
      const resolve = await providerBuilds(ctx)
      await mountBrowserAssets(ctx, http)
      const host = await mountRscHostRenderer(http, {
        builds: [
          {
            directory: home.root,
            artifact: home,
            renderer: {
              async render(request) {
                return takePageStream(request.context, request.signal) ?? homeWorker.render(request)
              },
            },
          },
        ],
        maxInlineFlightBytes: 16 * 1024 * 1024,
        resolveBuild: resolve,
        assetsPath,
        signal: lifetime.signal,
      })
      ctx.effect(() => () => host.close())

      ctx.provide('gatewayView', {
        viewMounts: new Map(viewMounts.map(mount => [mount.namespace, mount])),
        async supports(target, service, signal) {
          signal?.throwIfAborted()
          if (target.moduleId !== service) return false
          const build = await waitForSignal(resolve(target), signal)
          return build?.artifact.manifest.entries.includes(target.entryId) ?? false
        },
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
              if ('stream' in response) return { flight: response.stream.flight, close }
              opening = response.openStream(signal)
              return { flight: (await opening).flight, close }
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
              { ...page, layout: withPageMetadata(iconHref, page.layout) },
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
