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

export function decodeUserLookupRequest(data: Uint8Array): UserLookup {
  try {
    return userLookupSchema.parse(decodeJson(data))
  } catch (cause) {
    throw new RpcError('INVALID_ARGUMENT', 'Invalid User Center lookup request', { cause })
  }
}

export function encodeUserProfileResult(profile: UserProfile | null): Uint8Array {
  return encodeJson(profileResult.parse(profile))
}

export function decodeUserAccountRequest(data: Uint8Array): z.infer<typeof userAccountRequest> {
  try {
    return userAccountRequest.parse(decodeJson(data))
  } catch (cause) {
    throw new RpcError('INVALID_ARGUMENT', 'Invalid User Center account request', { cause })
  }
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
  const reply = await micro.request(
    userCenter,
    userAccountMethod,
    encodeJson(userAccountRequest.parse({ cookie })),
    options,
  )
  try {
    return accountResult.parse(decodeJson(reply))
  } catch (cause) {
    throw new RpcError('INTERNAL', 'Invalid User Center account response', { cause })
  }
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
  try {
    return z.boolean().parse(decodeJson(reply))
  } catch (cause) {
    throw new RpcError('INTERNAL', 'Invalid User Center administrator status', { cause })
  }
}

export async function getUserProfile(
  micro: Pick<MicroClient, 'request'>,
  input: UserLookup,
  options?: CallOptions,
): Promise<UserProfile | null> {
  const reply = await micro.request(userCenter, userProfileMethod, encodeJson(userLookupSchema.parse(input)), options)
  try {
    return profileResult.parse(decodeJson(reply))
  } catch (cause) {
    throw new RpcError('INTERNAL', 'Invalid User Center lookup response', { cause })
  }
}
