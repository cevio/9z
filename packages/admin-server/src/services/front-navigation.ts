import { setTimeout as delay } from 'node:timers/promises'
import { adminNavigationService } from '@9z/admin-shared'
import { registerFrontNavigation, type FrontNavigation } from '@9z/gateway-shared'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { controlOverviewPath, controlOverviewTitle } from '../models/control-view.model.js'

const snapshot: FrontNavigation = {
  namespace: adminNavigationService,
  // All Admin replicas publish the same revision and content.
  revision: 1,
  entries: [{ id: 'control', title: controlOverviewTitle, path: controlOverviewPath }],
}

async function publish(micro: Context['micro'], signal: AbortSignal) {
  while (!signal.aborted) {
    try {
      await registerFrontNavigation(micro, snapshot, { signal })
      return
    } catch (error) {
      if (!(error instanceof RpcError) || (error.code !== 'UNAVAILABLE' && error.code !== 'DEADLINE_EXCEEDED')) {
        throw error
      }
    }
    await delay(1_000, undefined, { signal })
  }
}

export const publishControlNavigation = {
  name: 'publish-control-navigation',
  inject: ['micro'],
  apply(ctx: Context) {
    ctx.effect(() => {
      const lifetime = new AbortController()
      const publishing = publish(ctx.micro, lifetime.signal).catch(error => {
        if (!lifetime.signal.aborted) ctx.logger.error(error)
      })
      return async () => {
        lifetime.abort()
        await publishing
      }
    })
  },
}
