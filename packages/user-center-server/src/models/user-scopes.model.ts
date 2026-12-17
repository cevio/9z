import { userLevels } from '@9z/user-center-shared'
import { scopeList, scopeQuery } from '@9z/user-center-shared/scopes'
import { userLookupSchema } from '@9z/user-center-shared/users'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import { type EntityManager, In } from 'typeorm'
import { z } from 'zod'
import { userEntity } from '../entities/user.js'
import { userScopeEntity } from '../entities/user-scope.js'
import type {} from '../services/scope-directory.service.js'
import { AccountError } from './account.model.js'

export const targetSchema = userLookupSchema.extend({ actorId: userLookupSchema.shape.userId })
export const changeSchema = targetSchema.extend({ version: z.int().nonnegative(), add: scopeList, remove: scopeList })
async function load(transaction: EntityManager, actorId: string, userId: string, write = false) {
  const accounts = await transaction.getRepository(userEntity).find({
    where: { id: In([actorId, userId]) },
    select: { id: true, forbidden: true, level: true, scope_version: true },
    order: { id: 'ASC' },
    lock: { mode: write ? 'pessimistic_write' : 'pessimistic_read' },
  })
  const actor = accounts.find(a => a.id === actorId)
  if (actor?.level !== userLevels.superAdmin || actor.forbidden) throw new AccountError(403, '没有管理权限。')
  const target = accounts.find(a => a.id === userId)
  if (!target) throw new AccountError(404, '账号不存在。')
  return { version: target.scope_version, scopes: await bindings(transaction, userId) }
}
async function bindings(db: EntityManager, userId: string, candidates?: string[]) {
  return (
    await db.getRepository(userScopeEntity).findBy({ user_id: userId, ...(candidates && { scope: In(candidates) }) })
  )
    .map(row => row.scope)
    .sort()
}
const model = defineModel('userScopes', {
  inspect: defineModelOperation({
    schema: targetSchema,
    inject: ['typeorm', 'scopeDirectory'],
    async execute({ actorId, userId }, { signal }, { typeorm, scopeDirectory }) {
      const record = await typeorm.transaction(tx => load(tx, actorId, userId))
      return { ...record, catalogs: await scopeDirectory.list(undefined, signal) }
    },
  }),
  change: defineModelOperation({
    schema: changeSchema,
    inject: ['typeorm', 'scopeDirectory'],
    async execute({ actorId, userId, version, add, remove }, { signal }, { typeorm, scopeDirectory }) {
      if (add.some(scope => remove.includes(scope))) throw new AccountError(400, '不能同时添加和移除同一权限。')
      async function check(tx: EntityManager, write: boolean) {
        const before = await load(tx, actorId, userId, write)
        if (
          before.version !== version ||
          add.some(scope => before.scopes.includes(scope)) ||
          remove.some(scope => !before.scopes.includes(scope))
        )
          throw new AccountError(409, '权限已变更，请重新读取。')
      }
      if (add.length) {
        // Check the actor before consulting providers, then recheck under lock before committing.
        await typeorm.transaction(tx => check(tx, false))
        const active = await scopeDirectory.list(add, signal)
        const valid = new Set(active.flatMap(group => group.permissions.map(p => p.scope)))
        if (!add.every(scope => valid.has(scope))) throw new AccountError(409, '权限目录已变化，请重新读取。')
      }
      return typeorm.transaction(async tx => {
        await check(tx, true)
        signal?.throwIfAborted()
        const repo = tx.getRepository(userScopeEntity)
        if (remove.length) await repo.delete({ user_id: userId, scope: In(remove) })
        if (add.length) await repo.insert(add.map(scope => ({ user_id: userId, scope })))
        const changed = remove.length > 0 || add.length > 0
        if (changed) await tx.getRepository(userEntity).update(userId, { scope_version: version + 1 })
        return { version: changed ? version + 1 : version, scopes: await bindings(tx, userId) }
      })
    },
  }),
  effective: defineModelOperation({
    schema: scopeQuery,
    inject: ['typeorm', 'scopeDirectory'],
    async execute({ userId, candidates }, { signal }, { typeorm, scopeDirectory }) {
      const active = { id: userId, forbidden: false }
      if (candidates?.length === 0) return (await typeorm.getRepository(userEntity).existsBy(active)) ? [] : null
      const owned = await typeorm.transaction('REPEATABLE READ', async tx => {
        if (!(await tx.getRepository(userEntity).existsBy(active))) return null
        return bindings(tx, userId, candidates)
      })
      if (!owned) return null
      if (!owned.length) return []
      const catalogs = await scopeDirectory.list(owned, signal)
      return catalogs
        .map(group => ({ ...group, permissions: group.permissions.filter(item => owned.includes(item.scope)) }))
        .filter(group => group.permissions.length)
    },
  }),
})
type Operations = InferModel<typeof model>
export type ScopeInspection = Awaited<ReturnType<Operations['inspect']>>
export type ScopeBinding = Awaited<ReturnType<Operations['change']>>

declare module '@ainess/model' {
  interface ModelTypes {
    userScopes: Operations
  }
}
export default model
