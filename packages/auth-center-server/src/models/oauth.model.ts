import { accessRequest, type AccessRequest, type AccessIdentity } from '@9z/auth-center-shared/access'
import { mcpResource } from '@9z/mcp-shared/paths'
import { mcpLocation, AuthorizationScene } from '@9z/auth-center-shared/scene'
import { secureUrl, loopback } from '@9z/mcp-shared/config'
import { oauthRequest, type OAuthRequest, type OAuthResponse } from '@9z/mcp-shared/protocol'
import { getConsentAccount, getUserScopes, scopeList } from '@9z/user-center-shared/scopes'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { readCookie } from '@9z/gateway-shared/protocol'
import { AuthorizationError } from '../protocol/authorization-error.js'
import { currentEpoch, digest, secret, lifetime } from '../stores/credentials.js'
import { type Grant, OAuthStore } from '../stores/oauth-store.js'
import { consentOptions, delegablePermissions, validateSelection } from './consent.js'

export const callback = secureUrl.refine(
  value => !['code', 'state', 'error', 'iss'].some(key => new URL(value).searchParams.has(key)),
)
export function redirectMatches(registered: string, actual: string) {
  if (registered === actual) return true
  const a = new URL(registered),
    b = new URL(actual)
  if (!loopback(a.hostname) || a.protocol !== 'http:') return false
  a.port = b.port
  return a.href === b.href
}
const registration = z.object({
  redirect_uris: z.array(callback).min(1).max(10),
  client_name: z.string().trim().min(1).max(128).optional(),
  token_endpoint_auth_method: z.literal('none').optional(),
  grant_types: z
    .array(z.enum(['authorization_code', 'refresh_token']))
    .default(['authorization_code'])
    .refine(v => v.includes('authorization_code')),
  response_types: z.tuple([z.literal('code')]).optional(),
})
const challenge = z.string().regex(/^[\w-]{43}$/)
const request = z.object({
  response_type: z.literal('code'),
  client_id: challenge,
  redirect_uri: callback,
  resource: z.string(),
  state: z.string().max(2048).optional(),
  scope: z.string().optional(),
  code_challenge_method: z.literal('S256'),
  code_challenge: challenge,
})
const reject = (error = 'invalid_request', status = 400): OAuthResponse => ({ status, body: { error } })
const name = (ref: string) => `__Host-9z_mcp_${digest(ref)}`
const cookieFor = (ref: string, value: string) =>
  `${name(ref)}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${value ? lifetime.request : 0}`
function parseScopes(scope: string) {
  const result = scopeList.safeParse(scope.split(' '))
  return result.success ? result.data : null
}
type Dependencies = Pick<Context, 'authCenter' | 'ioredis' | 'micro' | 'mcpSettings'>
const dependencies = ['authCenter', 'ioredis', 'micro', 'mcpSettings'] as const
class OAuth {
  readonly store: OAuthStore
  readonly origin: string
  readonly resource: string
  constructor(
    private ctx: Dependencies,
    private signal?: AbortSignal,
  ) {
    this.store = new OAuthStore(ctx.ioredis)
    const origin = ctx.mcpSettings.initial.origin
    if (!origin) throw new AuthorizationError(400, 'MCP 尚未启用。')
    this.origin = origin
    this.resource = mcpResource(origin)
  }
  async pending(ref: string, cookie: string) {
    const pending = await this.store.pending(ref)
    const binding = readCookie(cookie, name(ref))
    if (!pending || pending.resource !== this.resource || !binding || digest(binding) !== pending.browser)
      throw new AuthorizationError(400, '授权请求已失效，请从客户端重新发起。')
    return pending
  }
  async display(ref: string, cookie: string): Promise<ConsentView | null> {
    const pending = await this.pending(ref, cookie)
    const headers = new Headers({ cookie })
    const identity = await this.ctx.authCenter.findWebIdentity(headers)
    if (!identity?.sessionId) return null
    const { userId, sessionId } = identity
    const [account, previous, epoch] = await Promise.all([
      getConsentAccount(this.ctx.micro, userId, pending.requested, { signal: this.signal }),
      this.store.previous(pending, userId),
      this.ctx.authCenter.readEpoch(userId),
    ])
    if (!account) throw new AuthorizationError(400, '账号已不可用。')
    const active = previous && !previous.revoked && currentEpoch(previous.epoch, epoch) ? previous.scopes : undefined
    const review = pending.review?.session === sessionId ? pending.review.selected : undefined
    const options = consentOptions(account.groups, pending.requested, active, review)
    const proof = secret()
    if (
      !(await this.store.display(ref, pending, {
        session: sessionId,
        proof: digest(proof),
        shown: options.available,
        version: previous?.grantId ?? '',
        epoch,
      }))
    )
      throw new AuthorizationError(400, '请重新打开授权请求。')
    return {
      ref,
      proof,
      account: account.email,
      client: pending.clientName,
      host: new URL(pending.redirect).host,
      resource: this.resource,
      previous: !!active,
      changed: !!review,
      groups: options.groups,
      selected: options.selected,
    }
  }
  private async available(userId: string, candidates?: string[]) {
    const groups = await getUserScopes(this.ctx.micro, userId, candidates, { signal: this.signal })
    return groups ? delegablePermissions(groups, candidates).available : null
  }
  async decide({ cookie, params, selected }: Extract<OAuthRequest, { action: 'decide' }>): Promise<OAuthResponse> {
    const { request: ref, proof, decision } = params
    if (!ref || !proof || !['approve', 'deny'].includes(decision)) return reject()
    const pending = await this.pending(ref, cookie)
    const identity = await this.ctx.authCenter.findWebIdentity(new Headers({ cookie }))
    const { page } = pending
    if (!page || !identity || identity.sessionId !== page.session || page.proof !== digest(proof))
      return reject('access_denied', 403)
    const target = new URL(pending.redirect)
    if (pending.state !== undefined) target.searchParams.set('state', pending.state)
    target.searchParams.set('iss', this.origin)
    if (decision === 'deny') {
      if (!(await this.store.deny(ref, pending))) return reject()
      target.searchParams.set('error', 'access_denied')
    } else {
      const { userId, authTime } = identity
      const available = await this.available(userId, pending.requested)
      if (!available || !currentEpoch(page.epoch, await this.ctx.authCenter.readEpoch(userId)))
        return reject('access_denied', 403)
      if (!selected.length || selected.some(scope => !page.shown.includes(scope))) return reject('invalid_scope')
      const review = async () => {
        const retained = selected.filter(scope => available.includes(scope))
        return (await this.store.display(ref, pending, undefined, { session: page.session, selected: retained }))
          ? { status: 303, location: mcpLocation('continue', ref) }
          : reject('invalid_grant', 409)
      }
      if (available.length !== page.shown.length || !available.every(scope => page.shown.includes(scope)))
        return review()
      if (!validateSelection(selected, page.shown, available)) return reject('invalid_scope')
      this.signal?.throwIfAborted()
      const code = await this.store.approve(ref, pending, {
        userId,
        authTime,
        clientId: pending.clientId,
        resource: this.resource,
        scopes: selected,
        epoch: page.epoch,
      })
      if (!code) return review()
      target.searchParams.set('code', code)
    }
    return { status: 303, location: target.href, cookie: cookieFor(ref, '') }
  }
  private active(grant: Grant | null): grant is Grant {
    return !!grant && !grant.revoked && grant.resource === this.resource && grant.expires * 1000 > Date.now()
  }
  private async effective(grant: Grant, scope?: string | null) {
    if (!currentEpoch(grant.epoch, await this.ctx.authCenter.readEpoch(grant.userId))) return null
    const candidates = scope === undefined ? grant.scopes : grant.scopes.filter(value => value === scope)
    return this.available(grant.userId, candidates)
  }
  async access({ token, resource, scope }: AccessRequest): Promise<AccessIdentity | null> {
    const grant = await this.store.read(token)
    if (!this.active(grant)) return null
    if (resource !== undefined && resource !== grant.resource) return null
    if (grant.access !== digest(token) || !grant.accessUntil || grant.accessUntil * 1000 <= Date.now()) return null
    const scopes = await this.effective(grant, scope)
    if (!scopes) return null
    const { userId, clientId, grantId, authTime } = grant
    return { userId, clientId, grantId, authTime, resource: grant.resource, scopes }
  }
  async process(command: OAuthRequest): Promise<OAuthResponse> {
    if (command.action === 'register') {
      const result = registration.safeParse(command.params)
      if (!result.success) return reject('invalid_client_metadata')
      const { client_name, redirect_uris, grant_types } = result.data
      const client_id = await this.store.register({
        name: client_name ?? 'OAuth 客户端',
        redirects: redirect_uris,
        refresh: grant_types.includes('refresh_token'),
      })
      if (!client_id) return reject('temporarily_unavailable', 429)
      return {
        status: 201,
        body: {
          client_id,
          client_name: client_name ?? 'OAuth 客户端',
          redirect_uris,
          grant_types,
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        },
      }
    }
    if (command.action === 'authorize') {
      const parsed = request.safeParse(command.params)
      if (!parsed.success) return reject()
      const input = parsed.data
      const client = await this.store.client(input.client_id)
      if (!client?.redirects.some(registered => redirectMatches(registered, input.redirect_uri)))
        return reject('invalid_client')
      if (input.resource !== this.resource) return reject('invalid_target')
      const requested = input.scope === undefined ? undefined : parseScopes(input.scope)
      if (requested === null) return reject('invalid_scope')
      const binding = secret()
      const ref = await this.store.prepare({
        clientId: input.client_id,
        clientName: client.name,
        redirect: input.redirect_uri,
        resource: this.resource,
        challenge: input.code_challenge,
        refresh: client.refresh,
        requested,
        state: input.state,
        browser: digest(binding),
      })
      return { status: 302, cookie: cookieFor(ref, binding), location: mcpLocation('start', ref) }
    }
    if (command.action === 'decide') return this.decide(command)
    const revoke = command.action === 'revoke'
    const params = command.params
    const refresh = params.grant_type === 'refresh_token'
    const token = revoke ? params.token : refresh ? params.refresh_token : params.code
    if (!token) return reject()
    const grant = await this.store.read(token)
    const hash = digest(token)
    if (revoke) {
      if (grant && grant.clientId === params.client_id && [grant.access, grant.refresh].includes(hash))
        await this.store.revoke(grant)
      return { status: 200 }
    }
    const invalid = reject('invalid_grant')
    if (!this.active(grant)) return invalid
    if (params.client_id !== grant.clientId || params.resource !== this.resource) return invalid
    if (refresh && grant.refresh !== hash) {
      await this.store.revokeIfReused(grant, hash)
      return invalid
    }
    if (!refresh && params.grant_type !== 'authorization_code') return reject('unsupported_grant_type')
    if (
      !refresh &&
      (params.redirect_uri !== grant.redirect ||
        !/^[-.\w~]{43,128}$/.test(params.code_verifier ?? '') ||
        grant.challenge !== digest(params.code_verifier))
    )
      return invalid
    const available = await this.effective(grant)
    if (!available) return invalid
    let scopes = available
    if (params.scope !== undefined) {
      const requested = parseScopes(params.scope)
      if (!requested?.every(scope => scopes.includes(scope))) return reject('invalid_scope')
      scopes = requested
    }
    if (!scopes.length) return invalid
    const pair = await this.store.exchange(token, grant, scopes, refresh)
    return pair ? { status: 200, body: pair } : invalid
  }
}
export type ConsentView = {
  ref: string
  proof: string
  account: string
  client: string
  host: string
  resource: string
  previous: boolean
  changed: boolean
  groups: ReturnType<typeof consentOptions>['groups']
  selected: string[]
}
const page = z.strictObject({ ref: z.string(), cookie: z.string() })
const model = defineModel('oauth', {
  start: defineModelOperation({
    schema: page,
    inject: dependencies,
    async execute({ ref, cookie }, { signal }, ctx) {
      await new OAuth(ctx, signal).pending(ref, cookie)
      return ctx.authCenter.beginWeb(
        { scene: AuthorizationScene.Web, headers: new Headers({ cookie }) },
        mcpLocation('continue', ref),
      )
    },
  }),
  display: defineModelOperation({
    schema: page,
    inject: dependencies,
    execute({ ref, cookie }, { signal }, ctx) {
      return new OAuth(ctx, signal).display(ref, cookie)
    },
  }),
  access: defineModelOperation({
    schema: accessRequest,
    inject: dependencies,
    execute(input, { signal }, ctx) {
      if (!ctx.mcpSettings.initial.origin) return null
      return new OAuth(ctx, signal).access(input)
    },
  }),
  protocol: defineModelOperation({
    schema: oauthRequest,
    inject: dependencies,
    async execute(command, { signal }, ctx) {
      try {
        return await new OAuth(ctx, signal).process(command)
      } catch (error) {
        if (error instanceof AuthorizationError) return reject()
        throw error
      }
    },
  }),
})
declare module '@ainess/model' {
  interface ModelTypes {
    oauth: InferModel<typeof model>
  }
}
export default model
