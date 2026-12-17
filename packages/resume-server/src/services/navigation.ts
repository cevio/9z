import { setTimeout as delay } from 'node:timers/promises'
import { registerAdminNavigation } from '@9z/admin-shared'
import { registerFrontNavigation } from '@9z/home-shared'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { resume, pages, managementPath, type Menu } from '../protocol/routes.js'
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
  name: 'publish-resume-navigation',
  inject: ['micro'],
  apply(ctx: Context) {
    ctx.effect(() => {
      const lifetime = new AbortController()
      const { signal } = lifetime
      const jobs = [
        publish(
          () =>
            registerFrontNavigation(
              ctx.micro,
              { namespace: resume, revision: 1, entries: [{ id: resume, title: '简历', path: 'edit', order: 220 }] },
              { signal },
            ),
          signal,
        ),
        publish(
          () =>
            registerAdminNavigation(
              ctx.micro,
              {
                namespace: resume,
                revision: 2,
                entries: [
                  {
                    id: resume,
                    title: '简历',
                    icon: 'file-user',
                    order: 110,
                    children: [child('list', 10), child('shares', 20)],
                  },
                ],
              },
              { signal },
            ),
          signal,
        ),
      ].map(job =>
        job.catch(error => {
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
