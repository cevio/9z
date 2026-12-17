import { decodeJson, encodeJson } from '@9z/gateway-shared/protocol'
import type { MicroClient } from '@ainess/micro'
import { RpcError } from '@ainess/rpc'
import { z } from 'zod'
import { userCenter, userLevels, type UserLevel } from './routes.js'

export const userProfileMethod = 'users.profile'
export const userLevelMethod = 'users.access-level'
export const userAccountMethod = 'users.account'

export const userLookupSchema = z.strictObject({ userId: z.uuid().transform(value => value.toLowerCase()) })
const levelSchema = z.literal([userLevels.member, userLevels.admin, userLevels.superAdmin])
export const userProfileSchema = userLookupSchema.extend({
  nick_name: z.string().nullable(),
  avatar_url: z.string().nullable(),
  bio: z.string().nullable(),
  website_url: z.string().nullable(),
  level: levelSchema,
})
const userAccountRequest = z.strictObject({ cookie: z.string() })
const userAccountSchema = z.strictObject({
  email: z.string(),
  nick_name: z.string().nullable(),
  avatar_url: z.string().nullable(),
})

export type UserLookup = z.infer<typeof userLookupSchema>
export type UserProfile = z.infer<typeof userProfileSchema>
export type UserAccount = z.infer<typeof userAccountSchema>

const profileResult = userProfileSchema.nullable()
const accountResult = userAccountSchema.nullable()

function decode<Output>(
  schema: z.ZodType<Output>,
  data: Uint8Array,
  code: 'INVALID_ARGUMENT' | 'INTERNAL',
  subject: string,
): Output {
  try {
    return schema.parse(decodeJson(data))
  } catch (cause) {
    throw new RpcError(code, `Invalid User Center ${subject}`, { cause })
  }
}

export function decodeUserLookupRequest(data: Uint8Array): UserLookup {
  return decode(userLookupSchema, data, 'INVALID_ARGUMENT', 'lookup request')
}

export function encodeUserProfileResult(profile: UserProfile | null): Uint8Array {
  return encodeJson(profileResult.parse(profile))
}

export function decodeUserAccountRequest(data: Uint8Array): z.infer<typeof userAccountRequest> {
  return decode(userAccountRequest, data, 'INVALID_ARGUMENT', 'account request')
}

export function encodeUserAccountResult(account: UserAccount | null): Uint8Array {
  return encodeJson(accountResult.parse(account))
}

type CallOptions = Parameters<MicroClient['request']>[3]

export async function getUserAccount(
  micro: Pick<MicroClient, 'request'>,
  cookie: string,
  options?: CallOptions,
): Promise<UserAccount | null> {
  const reply = await micro.request(userCenter, userAccountMethod, encodeJson({ cookie }), options)
  return decode(accountResult, reply, 'INTERNAL', 'account response')
}

export async function getUserLevel(micro: Pick<MicroClient, 'request'>, userId: string, options?: CallOptions) {
  const reply = await micro.request(
    userCenter,
    userLevelMethod,
    encodeJson(userLookupSchema.parse({ userId })),
    options,
  )
  return decode(levelSchema.nullable(), reply, 'INTERNAL', 'user level')
}

export function canAccessControl(level: UserLevel | null) {
  return level === userLevels.admin || level === userLevels.superAdmin
}
export function isSuperAdmin(level: UserLevel | null) {
  return level === userLevels.superAdmin
}

export async function getUserProfile(
  micro: Pick<MicroClient, 'request'>,
  input: UserLookup,
  options?: CallOptions,
): Promise<UserProfile | null> {
  const reply = await micro.request(userCenter, userProfileMethod, encodeJson(userLookupSchema.parse(input)), options)
  return decode(profileResult, reply, 'INTERNAL', 'lookup response')
}

export const adminAccountSearch = z.strictObject({
  keyword: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .refine(value => !value.includes('\0')),
  after: z.uuid().optional(),
})
const accountBatchSize = 10
export const adminAccountQuery = z.union([
  z.strictObject({ ids: z.array(z.uuid()).min(1).max(accountBatchSize), level: levelSchema.optional() }),
  adminAccountSearch,
  adminAccountSearch.partial().extend({ level: levelSchema }),
])
export const adminAccountPageSize = 500
const accountSummary = userAccountSchema.pick({ email: true, nick_name: true }).extend({ id: z.uuid() })
export type AdminAccount = z.output<typeof accountSummary>
const accountDetails = z.array(accountSummary).max(accountBatchSize)
const accountIds = z.array(accountSummary.pick({ id: true })).max(adminAccountPageSize)
const adminResult = z.union([accountDetails, accountIds]).nullable()
type AdminLookup = z.output<typeof adminAccountQuery> & { cookie: string }
const accountRequest = z.union(adminAccountQuery.options.map(s => s.extend({ cookie: z.string().min(1) })))
export function decodeAdminAccounts(data: Uint8Array) {
  return decode(accountRequest, data, 'INVALID_ARGUMENT', 'account query')
}
export function encodeAdminAccounts(data: z.input<typeof adminResult>) {
  return encodeJson(adminResult.parse(data))
}
export async function adminAccounts(
  micro: Pick<MicroClient, 'request'>,
  input: AdminLookup,
  options?: CallOptions,
): Promise<(Pick<AdminAccount, 'id'> & Partial<AdminAccount>)[] | null> {
  const query = accountRequest.parse(input)
  const bytes = await micro.request(userCenter, 'users.accounts', encodeJson(query), options)
  if ('ids' in query) {
    const requested = new Set(query.ids.map(id => id.toLowerCase()))
    const details = accountDetails.refine(rows => rows.every(row => requested.has(row.id.toLowerCase())))
    return decode(details.nullable(), bytes, 'INTERNAL', 'account details')
  }
  const after = query.after?.toLowerCase() ?? ''
  const page = accountIds.refine(rows =>
    rows.every(({ id }, i) => id.toLowerCase() > (i ? rows[i - 1].id.toLowerCase() : after)),
  )
  return decode(page.nullable(), bytes, 'INTERNAL', 'account search')
}
