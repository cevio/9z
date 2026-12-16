import { subscribeConfigs } from '@9z/configs-shared'
import type { Context } from '@deepseek-ai/cordis'
import { site, siteDefaults, type SiteBrand } from './site.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly siteBrand: { readonly current: SiteBrand }
  }
}

export const siteBrand = {
  name: 'site-brand',
  inject: ['micro'],
  apply(ctx: Context) {
    const { name, titleSeparator } = siteDefaults
    let current: SiteBrand = { name, titleSeparator }
    ctx.provide('siteBrand', {
      get current() {
        return current
      },
    })
    ctx.effect(() => {
      const lifetime = new AbortController()
      const subscription = subscribeConfigs(ctx.micro, site, {
        fields: ['name', 'titleSeparator'],
        signal: lifetime.signal,
        onChange: next => {
          current = next
        },
      }).catch(error => {
        if (!lifetime.signal.aborted) ctx.logger.error(error)
      })
      return async () => {
        lifetime.abort()
        await subscription
      }
    })
  },
}
