import { userLevels } from '@9z/user-center-shared'
import { adminPagination, adminPageSize } from '@9z/admin-shared/pagination'
import {
  adminAccountQuery,
  adminAccountPageSize,
  type AdminAccount,
  type UserAccount,
  userLookupSchema,
} from '@9z/user-center-shared/users'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import type { Repository } from 'typeorm'
import { type User, userEntity } from '../entities/user.js'
import { users as userSettings } from '../protocol/configs.js'
import type {} from '../services/user-profile-cache.service.js'

export const adminUserListSchema = userLookupSchema.extend({
  page: adminPagination.shape.page,
  limit: adminPageSize.optional(),
})

async function findAccount(
  users: Repository<User>,
  where: Pick<User, 'id'> & Partial<Pick<User, 'level' | 'forbidden'>>,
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
  level: defineModelOperation({
    schema: userLookupSchema,
    inject: ['typeorm'],
    async execute({ userId }, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      const account = await typeorm
        .getRepository(userEntity)
        .findOne({ select: { level: true }, where: { id: userId, forbidden: false } })
      return account?.level ?? null
    },
  }),
  adminAccounts: defineModelOperation({
    schema: userLookupSchema.extend({ query: adminAccountQuery }),
    inject: ['typeorm'],
    async execute({ userId, query }, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      const users = typeorm.getRepository(userEntity)
      if (!(await users.existsBy({ id: userId, level: userLevels.superAdmin, forbidden: false }))) return null
      const select = users.createQueryBuilder('u').select('u.id', 'id').orderBy('u.id', 'ASC')
      if ('level' in query && query.level !== undefined) select.andWhere('u.level = :level', { level: query.level })
      if ('ids' in query)
        return select
          .addSelect('u.email', 'email')
          .addSelect('u.nick_name', 'nick_name')
          .andWhereInIds(query.ids)
          .getRawMany<AdminAccount>()
      if (query.keyword)
        select.andWhere(
          '(strpos(lower(u.email),lower(:keyword)) > 0 OR strpos(lower(u.nick_name),lower(:keyword)) > 0)',
          {
            keyword: query.keyword,
          },
        )
      if (query.after) select.andWhere('u.id > :after', { after: query.after })
      return select.limit(adminAccountPageSize).getRawMany<{ id: string }>()
    },
  }),
  listForAdmin: defineModelOperation({
    schema: adminUserListSchema,
    inject: ['typeorm', 'businessConfigs'],
    execute({ userId, page, limit }, { signal }, { typeorm, businessConfigs }) {
      const { pageSize: configuredSize, order } = businessConfigs.read(userSettings)
      const pageSize = limit ?? configuredSize
      signal?.throwIfAborted()
      return typeorm.transaction('REPEATABLE READ', async transaction => {
        const users = transaction.getRepository(userEntity)
        const account = await findAccount(users, { id: userId, level: userLevels.superAdmin, forbidden: false })
        if (!account) return null
        signal?.throwIfAborted()
        const [records, total] = await users.findAndCount({
          select: {
            id: true,
            email: true,
            nick_name: true,
            avatar_url: true,
            level: true,
            forbidden: true,
            created_at: true,
          },
          order:
            order === '昵称升序'
              ? { nick_name: 'ASC', id: 'ASC' }
              : { created_at: order === '最早注册' ? 'ASC' : 'DESC', id: 'ASC' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        })
        return {
          account,
          users: records.map(({ id, email, nick_name, avatar_url, level, forbidden, created_at }) => ({
            id,
            email,
            nick_name,
            avatar_url,
            level,
            forbidden,
            created_at: created_at.toISOString(),
          })),
          page,
          pageSize,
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
