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
import type { PasskeyOwner } from '../models/passkey.model.js'
import { accountHOM, type AccountCall, respond } from './account-route.js'

type Submit<T> = (ctx: Context, data: T, call: AccountCall) => Promise<Uint8Array>
type PasskeyRequest = { body: HomRequest['body']; cookie: string; origin: string }
type ManagementRequest = PasskeyOwner & { input: Record<string, unknown> }

// Document GETs have no reliable Origin header. Match the configured host for display only.
export function passkeyPageOrigin(ctx: Context, request: ViewRequest) {
  const origin = ctx.userCenterSettings.passkeyOrigin
  const host = request.headers.host
  if (origin && host?.length === 1 && host[0].toLowerCase() === new URL(origin).host) return origin
}

export function passkeyOwner(identity: VerifiedIdentity | null, origin: string | undefined): PasskeyOwner | undefined {
  if (!origin || !identity?.sessionId) return
  return { origin, session: { ...identity, sessionId: identity.sessionId } }
}

export function passkeySubmission(action: PasskeyAction, submit: Submit<PasskeyRequest>) {
  return accountHOM(passkeyPath(action), 'POST', async (ctx, { body, headers }, call) => {
    const origin = ctx.userCenterSettings.passkeyOrigin
    if (!origin || headers.origin?.[0] !== origin || !allowsSameOriginRequest(headers)) {
      return respond(403, { error: '请从本站发起通行密钥请求。' })
    }
    return submit(ctx, { origin, body, cookie: joinCookieHeaders(headers.cookie) }, call)
  })
}

const management = z.looseObject({ expectedUserId: z.uuid() })

export function managePasskeys(action: Exclude<PasskeyAction, 'login'>, submit: Submit<ManagementRequest>) {
  return passkeySubmission(action, async (ctx, { body, origin, cookie }, call) => {
    const identity = cookie ? await authorizationClient(ctx.micro, call.signal)('identity', { cookie }) : null
    const owner = passkeyOwner(identity, origin)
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
