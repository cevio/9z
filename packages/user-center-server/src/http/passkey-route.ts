import type { VerifiedIdentity } from '@9z/auth-center-shared'
import { allowsSameOriginRequest, joinCookieHeaders, type HomRequest, type ViewRequest } from '@9z/gateway-shared'
import { passkeyPath, type PasskeyAction } from '@9z/user-center-shared'
import type { Context } from '@deepseek-ai/cordis'
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/server'
import { z } from 'zod'
import { authorizationClient } from '../clients/authorization-client.js'
import type { PasskeyOwner, PasskeySite } from '../models/passkey.model.js'
import { accountHOM, type AccountCall, respond } from './account-route.js'

type Submit<T> = (ctx: Context, data: T, call: AccountCall) => Promise<Uint8Array>
type PasskeyRequest = PasskeySite & { body: HomRequest['body']; cookie: string }
type ManagementRequest = PasskeyOwner & { input: Record<string, unknown> }

export function passkeySite(ctx: Context, { headers, method }: ViewRequest | HomRequest): PasskeySite | undefined {
  const config = ctx.userCenterSettings.passkey
  if (!config || headers.host?.length !== 1) return
  const host = headers.host[0].toLowerCase()
  // Page GETs have no reliable Origin. Submissions must match the exact origin on this host.
  const origin = config.origins.find(
    value => new URL(value).host === host && (method !== 'POST' || value === headers.origin?.[0]),
  )
  if (origin) return { origin, rpId: config.rpId }
}

export function passkeyOwner(
  identity: VerifiedIdentity | null,
  site: PasskeySite | undefined,
): PasskeyOwner | undefined {
  if (!site || !identity?.sessionId) return
  return { ...site, session: { ...identity, sessionId: identity.sessionId } }
}

export function passkeySubmission(action: PasskeyAction, submit: Submit<PasskeyRequest>) {
  return accountHOM(passkeyPath(action), 'POST', async (ctx, request, call) => {
    const site = passkeySite(ctx, request)
    const { body, headers } = request
    if (!site || !allowsSameOriginRequest(headers)) {
      return respond(403, { error: '请从本站发起通行密钥请求。' })
    }
    return submit(ctx, { ...site, body, cookie: joinCookieHeaders(headers.cookie) }, call)
  })
}

const management = z.looseObject({ expectedUserId: z.uuid() })

export function managePasskeys(action: Exclude<PasskeyAction, 'login'>, submit: Submit<ManagementRequest>) {
  return passkeySubmission(action, async (ctx, { body, cookie, ...site }, call) => {
    const identity = cookie ? await authorizationClient(ctx.micro, call.signal)('identity', { cookie }) : null
    const owner = passkeyOwner(identity, site)
    if (!owner) return respond(401, { error: '请重新登录后管理通行密钥。' })
    const { expectedUserId, ...input } = management.parse(body)
    if (expectedUserId !== owner.session.userId) return respond(409, { error: '登录账号已更换，请重新加载资料。' })
    return submit(ctx, { ...owner, input }, call)
  })
}

export function passkeyOptions(
  options: PublicKeyCredentialCreationOptionsJSON | PublicKeyCredentialRequestOptionsJSON,
) {
  // WebAuthn options can contain undefined optional properties. HOM accepts JSON values only.
  return respond(200, { ok: true, options: JSON.parse(JSON.stringify(options)) })
}
