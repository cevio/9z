import { setTimeout as delay } from 'node:timers/promises'
import { submitScopes } from '@9z/user-center-shared/scopes'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { catalog } from '../protocol/scopes.js'

export const publishScopes = {
  name: 'blog-scopes',
  inject: ['micro'],
  apply(ctx: Context) {
    const micro = ctx.micro
    ctx.effect(() => {
      const lifetime = new AbortController()
      const { signal } = lifetime
      async function publish() {
        let retry = 500
        while (!signal.aborted) {
          try {
            await submitScopes(micro, catalog, { signal })
            retry = 500
            await delay(30000, undefined, { signal })
          } catch (error) {
            if (!(error instanceof RpcError) || !['UNAVAILABLE', 'DEADLINE_EXCEEDED'].includes(error.code)) throw error
            await delay(retry, undefined, { signal })
            retry = Math.min(retry * 2, 10000)
          }
        }
      }
      const done = publish().catch(error => {
        if (!signal.aborted) ctx.logger.error(error)
      })
      return () => {
        lifetime.abort()
        return done
      }
    })
  },
}
