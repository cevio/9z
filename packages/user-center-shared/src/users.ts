import { decodeJson, encodeJson } from '@9z/gateway-shared/protocol'
import type { MicroClient } from '@ainess/micro'
import { RpcError } from '@ainess/rpc'
import { z } from 'zod'
import { userCenter } from './routes.js'

export const userProfileMethod = 'users.profile'
export const userAdminStatusMethod = 'users.admin-status'
export const userAccountMethod = 'users.account'

export const userLookupSchema = z.strictObject({ userId: z.uuid().transform(value => value.toLowerCase()) })
export const userProfileSchema = userLookupSchema.extend({
  nick_name: z.string().nullable(),
  avatar_url: z.string().nullable(),
  bio: z.string().nullable(),
  website_url: z.string().nullable(),
  is_admin: z.boolean(),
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

export async function getUserAdminStatus(
  micro: Pick<MicroClient, 'request'>,
  userId: string,
  options?: CallOptions,
): Promise<boolean> {
  const reply = await micro.request(
    userCenter,
    userAdminStatusMethod,
    encodeJson(userLookupSchema.parse({ userId })),
    options,
  )
  return decode(z.boolean(), reply, 'INTERNAL', 'administrator status')
}

export async function getUserProfile(
  micro: Pick<MicroClient, 'request'>,
  input: UserLookup,
  options?: CallOptions,
): Promise<UserProfile | null> {
  const reply = await micro.request(userCenter, userProfileMethod, encodeJson(userLookupSchema.parse(input)), options)
  return decode(profileResult, reply, 'INTERNAL', 'lookup response')
}

export const adminAccountQuery = z.union([
  z.strictObject({ ids: z.array(z.uuid()).min(1).max(10) }),
  z.strictObject({ keyword: z.string().trim().min(1).max(160), after: z.uuid().optional() }),
])
export const adminAccountPageSize = 500
const adminResult = z.array(z.strictObject({ id: z.uuid(), email: z.string().optional() })).nullable()
type AdminLookup = z.output<typeof adminAccountQuery> & { cookie: string }
const accountRequest = z.union(adminAccountQuery.options.map(s => s.extend({ cookie: z.string().min(1) })))
export function decodeAdminAccounts(data: Uint8Array) {
  return decode(accountRequest, data, 'INVALID_ARGUMENT', 'account query')
}
export function encodeAdminAccounts(data: z.input<typeof adminResult>) {
  return encodeJson(adminResult.parse(data))
}
export async function adminAccounts(micro: Pick<MicroClient, 'request'>, input: AdminLookup, options?: CallOptions) {
  const bytes = await micro.request(userCenter, 'users.accounts', encodeJson(accountRequest.parse(input)), options)
  return decode(adminResult, bytes, 'INTERNAL', 'administrative accounts')
}
