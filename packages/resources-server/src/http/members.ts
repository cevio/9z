import { userLevels } from '@9z/user-center-shared'
import { adminAccountPageSize, adminAccountSearch, adminAccounts, isSuperAdmin } from '@9z/user-center-shared/users'
import type { Context } from '@deepseek-ai/cordis'
import type { z } from 'zod'
import { permit, ResourcesError } from '../models/errors.js'
import { listMembersInputSchema, projectRef } from '../protocol/schema.js'
import type { Member } from '../protocol/views.js'
import { manage, type Call } from './api.js'

const filter = adminAccountSearch.partial()
const search = projectRef.extend(filter.shape)
async function administrators(
  ctx: Context,
  { caller, signal }: Call,
  cookie: string,
  query: z.output<typeof filter> | { ids: string[] },
) {
  permit(isSuperAdmin(caller.level))
  const result = await adminAccounts(ctx.micro, { cookie, ...query, level: userLevels.admin }, { signal })
  if (!result) throw new ResourcesError('FORBIDDEN')
  return result
}

function members(
  users: Awaited<ReturnType<typeof administrators>>,
  grants: Map<string, Member['permissions']>,
): Member[] {
  return users.map(({ id: userId, nick_name: nickname, email }) => ({
    userId,
    nickname,
    email,
    permissions: grants.get(userId) ?? [],
  }))
}

export const searchMembers = manage(async (ctx, body, call, cookie) => {
  const { projectId, ...query } = search.parse(body)
  const model = ctx.models.resourceManagement
  await model.memberAccess({ projectId }, call)
  const matches = await administrators(ctx, call, cookie, query)
  const ids = matches.slice(0, 10).map(item => item.id)
  if (!ids.length) return { items: [] }
  const [users, permissions] = await Promise.all([
    administrators(ctx, call, cookie, { ids }),
    model.memberPermissions({ projectId, ids }, call),
  ])
  return { items: members(users, permissions), after: matches.length > ids.length ? ids.at(-1) : null }
})
export const listMembers = manage(async (ctx, body, call, cookie) => {
  const { projectId, page } = listMembersInputSchema.parse(body)
  const model = ctx.models.resourceManagement
  await model.memberAccess({ projectId }, call)
  const administratorIds: string[] = []
  let after: string | undefined
  for (;;) {
    const matches = await administrators(ctx, call, cookie, { after })
    administratorIds.push(...matches.map(user => user.id))
    if (matches.length < adminAccountPageSize) break
    after = matches.at(-1)?.id
  }
  const result = await model.listMembers({ projectId, page, administratorIds }, call)
  const ids = result.items.map(row => row.userId)
  const users = ids.length ? await administrators(ctx, call, cookie, { ids }) : []
  const permissions = new Map(result.items.map(item => [item.userId, item.permissions]))
  return { ...result, items: members(users, permissions) }
})
export const saveMember = manage(async (ctx, body, call, cookie) => {
  const save = ctx.models.resourceManagement.saveMember
  const input = save.inputSchema.parse(body)
  const users = await administrators(ctx, call, cookie, { ids: [input.userId] })
  if (!users.length) throw new ResourcesError('NOT_FOUND', '该账号不在管理员名单中，请重新选择。')
  return save(input, call)
})
