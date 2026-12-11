import { setTimeout as delay } from 'node:timers/promises'
import { type AdminNavigation, registerAdminNavigation } from '@9z/admin-shared'
import { userCenter, userCenterUsersListPath } from '@9z/user-center-shared'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'

const snapshot: AdminNavigation = {
  namespace: userCenter,
  revision: 2,
  entries: [
    {
      id: 'users',
      title: '用户',
      icon: 'users',
      children: [{ id: 'users-list', title: '用户列表', path: userCenterUsersListPath }],
    },
  ],
}

async function publish(micro: Context['micro'], signal: AbortSignal) {
  while (!signal.aborted) {
    try {
      await registerAdminNavigation(micro, snapshot, { signal })
      return
    } catch (error) {
      if (!(error instanceof RpcError) || (error.code !== 'UNAVAILABLE' && error.code !== 'DEADLINE_EXCEEDED')) {
        throw error
      }
    }
    await delay(1_000, undefined, { signal })
  }
}

export const publishAdminNavigation = {
  name: 'publish-user-center-admin-navigation',
  inject: ['micro'],
  apply(ctx: Context) {
    ctx.effect(() => {
      const lifetime = new AbortController()
      const publication = publish(ctx.micro, lifetime.signal).catch(error => {
        if (!lifetime.signal.aborted) ctx.logger.error(error)
      })
      return async () => {
        lifetime.abort()
        await publication
      }
    })
  },
}
