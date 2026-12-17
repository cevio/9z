import { defineModelOperation, type ModelCall } from '@ainess/model'
import type {} from '@ainess/typeorm'
import { QueryFailedError, type EntityManager, type SelectQueryBuilder } from 'typeorm'
import type { z } from 'zod'
import type { PostContentAuditReport } from './post-content-audit.js'

export type Viewer = {
  userId?: string
  unavailable?: boolean
  isSuperAdmin?: boolean
  scopes?: readonly string[]
  ipAddress?: string
  userAgent?: string
} | null

export class BlogError extends Error {
  constructor(
    readonly code:
      | 'invalid'
      | 'missing'
      | 'conflict'
      | 'cursor'
      | 'blocked'
      | 'forbidden'
      | 'unauthorized'
      | 'unavailable',
    readonly audit?: PostContentAuditReport,
  ) {
    super(code)
  }
}

export function requireUser(viewer: Viewer) {
  if (!viewer?.userId) throw new BlogError(viewer?.unavailable ? 'unavailable' : 'unauthorized')
  return viewer.userId
}
export class MissingScope extends BlogError {
  constructor(readonly scope: string) {
    super('forbidden')
  }
}

export function requireManagement(viewer: Viewer, scope?: string) {
  requireUser(viewer)
  if (scope && viewer?.scopes) {
    if (!viewer.scopes.includes(scope)) throw new MissingScope(scope)
  } else if (!viewer?.isSuperAdmin) throw new BlogError('forbidden')
}

export function existing<T>(value: T | null | undefined): T {
  if (value == null) throw new BlogError('missing')
  return value
}

export function operation<S extends z.ZodType, R>(
  schema: S,
  run: (manager: EntityManager, input: z.output<S>, call: ModelCall<Viewer>) => Promise<R>,
) {
  return defineModelOperation({
    schema,
    inject: ['typeorm'],
    async execute(input, call: ModelCall<Viewer>, { typeorm }) {
      call.signal?.throwIfAborted()
      const result = await run(typeorm.manager, input as z.output<S>, call)
      call.signal?.throwIfAborted()
      return result
    },
  })
}

export function manage<S extends z.ZodType, R>(
  schema: S,
  run: (manager: EntityManager, input: z.output<S>, caller: Viewer) => Promise<R>,
  scope?: string,
) {
  return operation(schema, async (manager, input, { caller, signal }) => {
    requireManagement(caller, scope)
    try {
      return await manager.transaction(async tx => {
        const value = await run(tx, input, caller)
        signal?.throwIfAborted()
        return value
      })
    } catch (error) {
      if (error instanceof QueryFailedError && ['23001', '23503', '23505'].includes(error.driverError.code))
        throw new BlogError('conflict')
      throw error
    }
  })
}

type SortField = 'sortOrder' | 'name' | 'createdAt' | 'publishedAt' | 'updatedAt'

export async function managementRows<T extends { id: string }>(
  query: SelectQueryBuilder<T>,
  { page, limit }: { page: number; limit: number },
  field: SortField,
  direction: 'ASC' | 'DESC',
) {
  const [items, total] = await query
    .orderBy(`${query.alias}.${field}`, direction)
    .addOrderBy(`${query.alias}.id`, direction)
    .skip((page - 1) * limit)
    .take(limit)
    .getManyAndCount()
  return { items, total, page, pageSize: limit }
}

export async function paginate<T extends { id: string }>(
  query: SelectQueryBuilder<T>,
  { limit, cursor, page }: { limit: number; cursor?: string; page?: number },
  field: SortField,
  direction: 'ASC' | 'DESC',
) {
  const column = `${query.alias}.${field}`
  const key = `${query.alias}.id`
  if (cursor) {
    // Read the sort key in the filtered set. Text preserves PostgreSQL's sub-millisecond precision.
    const anchor = await query
      .clone()
      .select(`CAST(${column} AS text)`, 'value')
      .andWhere(`${key} = :cursor`, { cursor })
      .getRawOne<{ value: string }>()
    if (!anchor) throw new BlogError('cursor')
    const op = direction === 'ASC' ? '>' : '<'
    query.andWhere(`(${column}, ${key}) ${op} (:value, :cursor)`, { value: anchor.value, cursor })
  }
  if (!limit) return { items: [] as T[], nextCursor: null }
  const rows = await query
    .orderBy(column, direction)
    .addOrderBy(key, direction)
    .offset(((page ?? 1) - 1) * limit)
    .limit(limit + 1)
    .getMany()
  const items = rows.slice(0, limit)
  return { items, nextCursor: rows.length > limit ? items[limit - 1].id : null }
}
