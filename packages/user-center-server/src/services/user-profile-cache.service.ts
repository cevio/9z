import type { UserProfile } from '@9z/user-center-shared/users'
import { defineService, type InferService } from '@ainess/framework'
import type {} from '@ainess/ioredis'
import { createRedisCache } from '@ainess/ioredis/cache'
import type {} from '@ainess/typeorm'
import type { DataSourceOptions } from 'typeorm'
import { userEntity } from '../entities/user.js'

const profileCache = defineService('userProfileCache', {
  inject: ['ioredis', 'typeorm'],
  setup(ctx) {
    const { typeorm, ioredis } = ctx
    const users = typeorm.getRepository(userEntity)
    const { host, port, url } = typeorm.options as Extract<DataSourceOptions, { type: 'postgres' }>
    const address = url ? new URL(url) : undefined
    // The Redis connection can stay unchanged when configuration switches the database.
    const namespace = JSON.stringify([
      '9z-user-center-profile',
      address?.searchParams.get('host') || address?.hostname || host || 'localhost',
      address?.searchParams.get('port') || address?.port || String(port ?? 5432),
      typeorm.driver.database,
      typeorm.driver.schema,
    ])
    const cache = createRedisCache<string, UserProfile>(ioredis, {
      namespace,
      key: userId => userId,
      ttlMs: 24 * 60 * 60_000,
      async load(userId, signal) {
        signal.throwIfAborted()
        const user = await users.findOne({
          where: { id: userId },
          select: { id: true, nick_name: true, avatar_url: true, bio: true, website_url: true, is_admin: true },
        })
        if (!user) return
        const { id, nick_name, avatar_url, bio, website_url, is_admin } = user
        return { userId: id, nick_name, avatar_url, bio, website_url, is_admin }
      },
    })
    return {
      read: cache.read,
      async refresh(userId: string) {
        try {
          await cache.refresh(userId)
        } catch (error) {
          // The profile write is already committed. The cache still expires on its own.
          ctx.logger.warn('Unable to refresh a user profile cache entry', error)
        }
      },
    }
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly userProfileCache: InferService<typeof profileCache>
  }
}

export default profileCache
