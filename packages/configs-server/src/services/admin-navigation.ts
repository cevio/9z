import { setTimeout as delay } from 'node:timers/promises'
import { type AdminNavigation, registerAdminNavigation } from '@9z/admin-shared'
import { configsService, settingsPath } from '@9z/configs-shared'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'

const snapshot: AdminNavigation = {
  namespace: configsService,
  revision: 1,
  entries: [{ id: 'settings', title: '设置', icon: 'settings', path: settingsPath, order: 200 }],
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
  name: 'publish-configs-admin-navigation',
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
