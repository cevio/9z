import type { HomePageData } from '@9z/home-shared'
import { defineService, type InferService } from '@ainess/framework'
import type {} from '@ainess/ioredis'
import { createRedisCache } from '@ainess/ioredis/cache'
import { waitForSignal } from '@ainess/runtime/abort'
import type {} from '@ainess/typeorm'
import type { DataSourceOptions } from 'typeorm'
import { readHomePage } from '../models/home-layout.model.js'

const homePageCache = defineService('homePageCache', {
  inject: ['ioredis', 'typeorm'],
  setup(ctx) {
    const { typeorm, ioredis } = ctx
    const { host, port, url } = typeorm.options as Extract<DataSourceOptions, { type: 'postgres' }>
    const address = url ? new URL(url) : undefined
    const namespace = JSON.stringify([
      '9z-home-blocks-v2',
      address?.searchParams.get('host') || address?.hostname || host || 'localhost',
      address?.searchParams.get('port') || address?.port || String(port ?? 5432),
      typeorm.driver.database,
      typeorm.driver.schema,
    ])
    const cache = createRedisCache<null, Omit<HomePageData, 'site'>>(ioredis, {
      namespace,
      key: () => 'home',
      ttlMs: 60_000,
      async load(_, signal) {
        signal.throwIfAborted()
        return typeorm.transaction('REPEATABLE READ', readHomePage)
      },
    })
    return {
      read(signal: AbortSignal) {
        signal.throwIfAborted()
        return waitForSignal(cache.read(null), signal)
      },
      async refresh() {
        try {
          await cache.refresh(null)
        } catch (error) {
          // The database write has committed. A failed refresh must not report a failed save.
          ctx.logger.warn('Unable to refresh the homepage cache', error)
        }
      },
    }
  },
})
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly homePageCache: InferService<typeof homePageCache>
  }
}
export default homePageCache
