import { userLevels } from '@9z/user-center-shared'
import {
  adminAccountSearch,
  adminAccounts,
  adminAccountPageSize,
  type adminAccountQuery,
} from '@9z/user-center-shared/users'
import { adminPagination } from '@9z/admin-shared/pagination'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { api, type Session } from './api.js'
import { requireAdmin, MediaError } from '../models/access.js'
const query = adminAccountSearch.pick({ keyword: true }).partial()
const accessFilter = adminPagination.pick({ page: true }).extend({ ...query.shape, enabled: z.boolean().optional() })
async function accounts(ctx: Context, session: Session, options: z.output<typeof adminAccountQuery>) {
  const result = await adminAccounts(ctx.micro, { ...options, cookie: session.cookie }, { signal: session.signal })
  if (!result) throw new MediaError(403, '无权查询用户')
  return result
}
async function matches(
  ctx: Context,
  session: Session,
  options: { keyword: string } | { keyword?: string; level: typeof userLevels.member },
) {
  const ids: string[] = []
  let after: string | undefined
  for (;;) {
    const rows = await accounts(ctx, session, { ...options, after })
    ids.push(...rows.map(r => r.id))
    if (rows.length < adminAccountPageSize) return ids
    after = rows.at(-1)?.id
  }
}
async function names(ctx: Context, session: Session, ids: string[], members = false) {
  const users = ids.length
    ? await accounts(ctx, session, { ids: [...new Set(ids)], ...(members ? { level: userLevels.member } : {}) })
    : []
  return new Map(users.map(u => [u.id, u]))
}
export async function accessPage(ctx: Context, session: Session, body: unknown) {
  requireAdmin(session.caller)
  const { keyword, ...input } = accessFilter.parse(body)
  const ids = await matches(ctx, session, { level: userLevels.member, keyword })
  const operation = ctx.models.mediaManagement.access
  const list = await operation({ ...input, ids }, session)
  const users = await names(
    ctx,
    session,
    list.items.map(i => i.id),
    true,
  )
  return { ...list, items: list.items.flatMap(i => (users.has(i.id) ? [{ ...i, ...users.get(i.id) }] : [])) }
}
export async function uploadsPage(ctx: Context, session: Session, body: unknown) {
  requireAdmin(session.caller)
  const operation = ctx.models.mediaManagement.uploads
  const input = operation.inputSchema.omit({ owners: true }).extend(query.shape).parse(body)
  const owners = input.keyword ? await matches(ctx, session, { keyword: input.keyword }) : undefined
  const list = await operation({ ...input, owners }, session)
  const users = await names(
    ctx,
    session,
    list.items.map(i => i.owner),
  )
  return { ...list, items: list.items.map(i => ({ ...i, user: users.get(i.owner) })) }
}
export function manage(action: 'access' | 'save' | 'uploads') {
  return api(async (ctx, body, session) => {
    if (action === 'access') return accessPage(ctx, session, body)
    if (action === 'uploads') return uploadsPage(ctx, session, body)
    requireAdmin(session.caller)
    const operation = ctx.models.mediaManagement.save
    const input = operation.inputSchema.omit({ targetLevel: true }).parse(body)
    const members = await names(ctx, session, [input.userId], true)
    const targetLevel = members.has(input.userId) ? userLevels.member : null
    return operation({ ...input, targetLevel }, session)
  })
}
