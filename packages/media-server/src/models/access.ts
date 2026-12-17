import { userLevels, type UserLevel } from '@9z/user-center-shared'
import { isSuperAdmin } from '@9z/user-center-shared/users'
import { defineModelOperation, type ModelCall } from '@ainess/model'
import type { Context } from '@deepseek-ai/cordis'
import { join } from 'node:path'
import { IsNull, type EntityManager } from 'typeorm'
import { z } from 'zod'
import { Grant, Item, type ItemRow } from '../entities/media.js'
import { sizeOf } from '../services/files.js'
import type {} from '../services/storage.service.js'

export type Actor = { userId: string; level: UserLevel }
export class MediaError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly total?: number,
  ) {
    super(message)
  }
}
export const grantLevels = Object.values(userLevels).filter(level => !isSuperAdmin(level))
export function requireSuperAdmin(actor: Actor) {
  if (!isSuperAdmin(actor.level)) throw new MediaError(403, '仅超级管理员可访问')
}
export function required<T>(value: T | null | undefined) {
  if (!value) throw new MediaError(404, '内容不存在')
  return value
}
export function conflict() {
  return new MediaError(409, '状态已变化，请重新读取')
}
export const uuid = z.uuid().toLowerCase()
export const idInput = z.strictObject({ id: uuid })
export const toggleItem = idInput.extend({ enabled: z.boolean() })
export const privateItem = { shareId: null, recommendedAt: null } as const
export const empty = z.strictObject({})
export type Access = { actor: Actor; db: EntityManager; storage: Context['mediaStorage']; signal?: AbortSignal }
export async function lockOwner(db: EntityManager, owner: string) {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [owner])
}
export async function requireAccess(db: EntityManager, actor: Actor) {
  if (!isSuperAdmin(actor.level) && !(await db.existsBy(Grant, { owner: actor.userId })))
    throw new MediaError(403, '没有媒体使用权限')
}
export async function originalPath(root: string, row: ItemRow, purpose: 'read' | 'reuse' = 'read') {
  const path = join(root, row.path)
  if ((await sizeOf(path)) !== row.size) {
    if (purpose === 'reuse') throw new MediaError(409, '原件不可用，无法复用')
    throw new MediaError(404, '原件不可用')
  }
  return path
}

// A queued writer may have passed the entry check before a revocation committed.
export async function lockWrite(db: EntityManager, actor: Actor) {
  await lockOwner(db, actor.userId)
  await requireAccess(db, actor)
}

export function operation<S extends z.ZodType, T>(
  schema: S,
  run: (access: Access, input: z.output<S>) => Promise<T>,
  scope: 'personal' | 'admin' = 'personal',
) {
  return defineModelOperation({
    schema,
    inject: ['typeorm', 'mediaStorage'],
    async execute(input, { caller, signal }: ModelCall<Actor>, { typeorm, mediaStorage }) {
      signal?.throwIfAborted()
      if (scope === 'admin') requireSuperAdmin(caller)
      else await requireAccess(typeorm.manager, caller)
      const result = await run(
        { actor: caller, db: typeorm.manager, storage: mediaStorage, signal },
        input as z.output<S>,
      )
      signal?.throwIfAborted()
      return result
    },
  })
}
export async function item({ actor, db }: Access, id: string, write = false) {
  return required(
    await db.findOne(Item, {
      where: { id, deleted: IsNull(), ...(write || !isSuperAdmin(actor.level) ? { owner: actor.userId } : {}) },
      ...(write ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    }),
  )
}
