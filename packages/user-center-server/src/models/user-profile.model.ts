import { type UserAccount, userLookupSchema } from '@9z/user-center-shared/users'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import type { Repository } from 'typeorm'
import { z } from 'zod'
import { type User, userEntity } from '../entities/user.js'
import type {} from '../services/user-profile-cache.service.js'

const adminUserPageSize = 20

export const adminUserListSchema = userLookupSchema.extend({
  page: z
    .int()
    .min(1)
    .max(Math.floor(Number.MAX_SAFE_INTEGER / adminUserPageSize)),
})

async function findAccount(
  users: Repository<User>,
  where: Pick<User, 'id'> & Partial<Pick<User, 'is_admin' | 'forbidden'>>,
): Promise<UserAccount | null> {
  const user = await users.findOne({ where, select: { email: true, nick_name: true, avatar_url: true } })
  if (!user) return null
  const { email, nick_name, avatar_url } = user
  return { email, nick_name, avatar_url }
}

const model = defineModel('userProfile', {
  getProfile: defineModelOperation({
    schema: userLookupSchema,
    inject: ['userProfileCache'],
    async execute({ userId }, { signal }, { userProfileCache }) {
      signal?.throwIfAborted()
      return (await userProfileCache.read(userId)) ?? null
    },
  }),
  getAccount: defineModelOperation({
    schema: userLookupSchema,
    inject: ['typeorm'],
    execute({ userId }, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      return findAccount(typeorm.getRepository(userEntity), { id: userId, forbidden: false })
    },
  }),
  isAdmin: defineModelOperation({
    schema: userLookupSchema,
    inject: ['typeorm'],
    execute({ userId }, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      return typeorm.getRepository(userEntity).existsBy({ id: userId, is_admin: true, forbidden: false })
    },
  }),
  listForAdmin: defineModelOperation({
    schema: adminUserListSchema,
    inject: ['typeorm'],
    execute({ userId, page }, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      return typeorm.transaction('REPEATABLE READ', async transaction => {
        const users = transaction.getRepository(userEntity)
        const account = await findAccount(users, { id: userId, is_admin: true, forbidden: false })
        if (!account) return null
        signal?.throwIfAborted()
        const [records, total] = await users.findAndCount({
          select: {
            id: true,
            email: true,
            nick_name: true,
            avatar_url: true,
            is_admin: true,
            forbidden: true,
            created_at: true,
          },
          order: { created_at: 'DESC', id: 'ASC' },
          skip: (page - 1) * adminUserPageSize,
          take: adminUserPageSize,
        })
        return {
          account,
          users: records.map(({ id, email, nick_name, avatar_url, is_admin, forbidden, created_at }) => ({
            id,
            email,
            nick_name,
            avatar_url,
            is_admin,
            forbidden,
            created_at: created_at.toISOString(),
          })),
          page,
          pageSize: adminUserPageSize,
          total,
        }
      })
    },
  }),
})

type UserProfileModel = InferModel<typeof model>
export type AdminUserList = Omit<NonNullable<Awaited<ReturnType<UserProfileModel['listForAdmin']>>>, 'account'>

declare module '@ainess/model' {
  interface ModelTypes {
    userProfile: UserProfileModel
  }
}

export default model
