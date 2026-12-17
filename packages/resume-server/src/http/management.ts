import { adminAccounts, adminAccountPageSize } from '@9z/user-center-shared/users'
import { ResumeError } from '../models/errors.js'
import {
  byId,
  resumesFilter,
  sharesFilter,
  type AdminDetail,
  type AdminList,
  type AdminRow,
} from '../protocol/contracts.js'
import type {} from '../models/management.model.js'
import { parseInput, type RequestContext } from './api.js'

async function accounts(
  { ctx, signal, cookie }: RequestContext,
  filter: { ids: string[] } | { keyword: string; after?: string },
) {
  const result = await adminAccounts(ctx.micro, { cookie, ...filter }, { signal })
  if (!result) throw new ResumeError('forbidden', '无权访问')
  return result
}
async function emails(call: RequestContext, rows: { owner: string }[]) {
  const ids = [...new Set(rows.map(r => r.owner))]
  const found = ids.length ? await accounts(call, { ids }) : []
  return new Map(found.map(r => [r.id, r.email]))
}
function accountFor(
  { owner, resume }: { owner: string; resume: Omit<AdminRow['resume'], 'account'> },
  lookup: Map<string, string | undefined>,
) {
  return { ...resume, account: lookup.get(owner) ?? null }
}
export async function adminList(call: RequestContext, body: unknown, sharing: boolean): Promise<AdminList> {
  const { ctx, caller, signal } = call
  const filters = parseInput(sharing ? sharesFilter : resumesFilter, body)
  const owners: string[] = []
  if (filters.keyword) {
    let after: string | undefined
    while (true) {
      const matches = await accounts(call, { keyword: filters.keyword, after })
      owners.push(...matches.map(r => r.id))
      if (matches.length < adminAccountPageSize) break
      after = matches.at(-1)?.id
    }
  }
  const model = ctx.models.resumeManagement
  const result = await (sharing ? model.shares : model.list)({ ...filters, owners }, { caller, signal })
  const lookup = await emails(call, result.items)
  return { ...result, items: result.items.map(row => ({ resume: accountFor(row, lookup), share: row.share })) }
}
export async function adminDetail(call: RequestContext, body: unknown, sharing: boolean): Promise<AdminDetail> {
  const { ctx, caller, signal } = call
  const model = ctx.models.resumeManagement
  const row = await (sharing ? model.readShare : model.read)(parseInput(byId, body), { caller, signal })
  const lookup = await emails(call, [row])
  const { owner: _owner, resume: _resume, ...detail } = row
  return { ...detail, resume: accountFor(row, lookup) }
}
