import { setTimeout as delay } from 'node:timers/promises'
import { registerAdminNavigation } from '@9z/admin-shared'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { resource, pages, managementPath, type Menu } from '../protocol/routes.js'
async function publish(attempt: () => Promise<unknown>, signal: AbortSignal) {
  let wait = 1000
  while (!signal.aborted) {
    try {
      await attempt()
      return
    } catch (error) {
      if (!(error instanceof RpcError) || !['UNAVAILABLE', 'DEADLINE_EXCEEDED'].includes(error.code)) throw error
    }
    await delay(wait, undefined, { signal })
    wait = Math.min(10000, wait * 2)
  }
}
export const publishNavigation = {
  name: 'publish-resource-navigation',
  inject: ['micro'],
  apply(ctx: Context) {
    ctx.effect(() => {
      const lifetime = new AbortController()
      const { signal } = lifetime
      const job = publish(
        () =>
          registerAdminNavigation(
            ctx.micro,
            {
              namespace: resource,
              revision: 3,
              entries: [
                {
                  id: resource,
                  title: '资源',
                  icon: 'folder-open',
                  order: 120,
                  children: [child('groups', 10), child('categories', 20), child('entries', 30)],
                },
              ],
            },
            { signal },
          ),
        signal,
      ).catch(error => {
        if (!signal.aborted) ctx.logger.error(error)
      })
      return async () => {
        lifetime.abort()
        await job
      }
    })
  },
}
function child(id: Menu, order: number) {
  return { id, title: pages[id], path: managementPath(id), order }
}
