import { setTimeout as delay } from 'node:timers/promises'
import { registerAdminNavigation } from '@9z/admin-shared'
import { registerFrontNavigation } from '@9z/home-shared'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { media, pages, managementPath, type Menu } from '../protocol/routes.js'

const title = '媒体'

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
  name: 'publish-media-navigation',
  inject: ['micro'],
  apply(ctx: Context) {
    ctx.effect(() => {
      const lifetime = new AbortController()
      const { signal } = lifetime
      const jobs = [
        () =>
          registerFrontNavigation(
            ctx.micro,
            { namespace: media, revision: 1, entries: [{ id: media, title, path: 'library', order: 230 }] },
            { signal },
          ),
        () =>
          registerAdminNavigation(
            ctx.micro,
            {
              namespace: media,
              revision: 1,
              entries: [
                {
                  id: media,
                  title,
                  icon: 'frame',
                  order: 130,
                  children: [child('uploads', 10), child('access', 20)],
                },
              ],
            },
            { signal },
          ),
      ].map(attempt =>
        publish(attempt, signal).catch(error => {
          if (!signal.aborted) ctx.logger.error(error)
        }),
      )
      return async () => {
        lifetime.abort()
        await Promise.all(jobs)
      }
    })
  },
}
function child(id: Menu, order: number) {
  return { id, title: pages[id], path: managementPath(id), order }
}
