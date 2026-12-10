import type { FieldValues } from '@9z/gateway-shared'
import { fingerprint, profileTokenSchema, profileTtlSeconds } from '../models/account.model.js'
import { userCenter } from '../protocol/namespace.js'

const cookieName = 'user_center_profile'
const profileCookiePaths = [`/-/api/${userCenter}/profile`, `/-/${userCenter}/profile`]
const profileTag = (token: string) => `"${fingerprint(token)}"`

function profileCookies(value: string, age: number): string[] {
  return profileCookiePaths.map(
    path => `${cookieName}=${value}; Path=${path}; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`,
  )
}

export const clearedProfileCookie = { 'set-cookie': profileCookies('', 0) }

export function grantedProfileHeaders(token: string): FieldValues {
  return { 'set-cookie': profileCookies(token, profileTtlSeconds), etag: [profileTag(token)] }
}

function readProfileToken(headers: FieldValues) {
  const prefix = `${cookieName}=`
  for (const header of headers.cookie ?? []) {
    for (const cookie of header.split(';')) {
      const value = cookie.trim()
      if (value.startsWith(prefix)) return value.slice(prefix.length)
    }
  }
  return ''
}

export function validatedProfileToken(headers: FieldValues) {
  const token = readProfileToken(headers)
  const match = headers['if-match']
  if (profileTokenSchema.safeParse(token).success && match?.length === 1 && match[0] === profileTag(token)) {
    return token
  }
  return null
}
