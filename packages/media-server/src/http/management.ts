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
import { grantLevels, requireSuperAdmin, MediaError } from '../models/access.js'
type AccountQuery = z.output<typeof adminAccountQuery>
const query = adminAccountSearch.pick({ keyword: true }).partial()
const accessFilter = adminPagination.pick({ page: true }).extend({ ...query.shape, enabled: z.boolean().optional() })
async function accounts(ctx: Context, session: Session, options: AccountQuery) {
  const result = await adminAccounts(ctx.micro, { ...options, cookie: session.cookie }, { signal: session.signal })
  if (!result) throw new MediaError(403, '无权查询用户')
  return result
}
async function matches(ctx: Context, session: Session, options: Exclude<AccountQuery, { ids: string[] }>) {
  const ids: string[] = []
  let after: string | undefined
  for (;;) {
    const rows = await accounts(ctx, session, { ...options, after })
    ids.push(...rows.map(r => r.id))
    if (rows.length < adminAccountPageSize) return ids
    after = rows.at(-1)?.id
  }
}
async function grantTargets(ctx: Context, session: Session, ids: string[]) {
  const groups = await Promise.all(
    grantLevels.map(async level => {
      const users = ids.length ? await accounts(ctx, session, { ids, level }) : []
      return users.map(user => [user.id, { user, level }] as const)
    }),
  )
  return new Map(groups.flat())
}
export async function accessPage(ctx: Context, session: Session, body: unknown) {
  requireSuperAdmin(session.caller)
  const { keyword, ...input } = accessFilter.parse(body)
  const groups = await Promise.all(grantLevels.map(level => matches(ctx, session, { level, keyword })))
  const ids = [...new Set(groups.flat())].sort()
  const operation = ctx.models.mediaManagement.access
  const list = await operation({ ...input, ids }, session)
  const targets = await grantTargets(
    ctx,
    session,
    list.items.map(i => i.id),
  )
  const items = list.items.flatMap(item => {
    const target = targets.get(item.id)
    return target ? [{ ...item, ...target.user }] : []
  })
  return { ...list, items }
}
export async function uploadsPage(ctx: Context, session: Session, body: unknown) {
  requireSuperAdmin(session.caller)
  const operation = ctx.models.mediaManagement.uploads
  const input = operation.inputSchema.omit({ owners: true }).extend(query.shape).parse(body)
  const owners = input.keyword ? await matches(ctx, session, { keyword: input.keyword }) : undefined
  const list = await operation({ ...input, owners }, session)
  const ids = [...new Set(list.items.map(i => i.owner))]
  const users = new Map((ids.length ? await accounts(ctx, session, { ids }) : []).map(user => [user.id, user]))
  return { ...list, items: list.items.map(i => ({ ...i, user: users.get(i.owner) })) }
}
export function manage(action: 'access' | 'save' | 'uploads' | 'recommend') {
  return api(async (ctx, body, session) => {
    if (action === 'access') return accessPage(ctx, session, body)
    if (action === 'uploads') return uploadsPage(ctx, session, body)
    requireSuperAdmin(session.caller)
    if (action === 'recommend') {
      const operation = ctx.models.mediaManagement.recommend
      return operation(operation.inputSchema.parse(body), session)
    }
    const operation = ctx.models.mediaManagement.save
    const input = operation.inputSchema.omit({ targetLevel: true }).parse(body)
    const targets = await grantTargets(ctx, session, [input.userId])
    const targetLevel = targets.get(input.userId)?.level ?? null
    return operation({ ...input, targetLevel }, session)
  })
}
