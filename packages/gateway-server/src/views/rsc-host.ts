import { readdir, readFile } from 'node:fs/promises'
import type { ViewSlot, ViewTarget } from '@9z/gateway-shared'
import type { HttpService } from '@ainess/http'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { createMicroRscRenderer } from '@ainess/rsc/micro'
import { mountRscHostRenderer, type RscHostPageOptions, type RscHostRenderer } from '@ainess/rsc-host'
import type { Context } from '@deepseek-ai/cordis'
import type { GatewayViewMount } from '../app.js'
import { withViewport } from './layout.js'
import { readRscMounts } from './rsc-mounts.js'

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

export function toRenderSlot({ target, input, context }: ViewSlot) {
  return { target, input: input ?? null, context: context ?? null }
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
      renderPage: RscHostRenderer['renderPage']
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
      const builds = await Promise.all(
        mounts.map(async ({ service, directory }) => {
          const artifact = await openRscArtifact(directory)
          const { manifest } = artifact
          allowed.set(buildKey(manifest), { service, entries: new Set(manifest.entries) })
          return {
            directory,
            artifact,
            renderer: createMicroRscRenderer(micro, {
              service,
              timeoutMs: false,
              firstResponseTimeoutMs: 5_000,
              readIdleTimeoutMs: 30_000,
            }),
          }
        }),
      )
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
        renderPage(request, content, page) {
          return host.renderPage(request, content, { ...page, layout: withViewport(page.layout) })
        },
      })
    },
  }
}
