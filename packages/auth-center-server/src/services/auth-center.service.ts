import { defineService, type InferService } from '@ainess/framework'
import type {} from '@ainess/ioredis'
import type {
  AuthorizationRequest,
  AuthorizationResponse,
  AuthorizationServices,
  CheckDecision,
  VerifiedIdentity,
  VerifiedLoginProof,
} from '../adapters/base-authorization-adapter.js'
import {
  flowCookieName,
  flowCookies,
  readCookie,
  sessionCookieName,
  WebAuthorizationAdapter,
} from '../adapters/web-authorization-adapter.js'
import { expiredLogin } from '../protocol/authorization-error.js'
import type { AuthorizationScene } from '../protocol/authorization-scene.js'
import { RedisWebAuthorizationStore } from '../stores/web-store.js'

type WebLogin = { challenge: string; binding: string; returnTo: string; identity: VerifiedLoginProof | null }

class AuthCenter {
  private readonly web: WebAuthorizationAdapter

  constructor(private readonly store: RedisWebAuthorizationStore) {
    const services: AuthorizationServices<AuthorizationScene.Web> = {
      findSession: token => store.findSession(token),
      revokeSession: token => store.revokeSession(token),
      async execute({ data }, { identity, flow }) {
        if (!flow) return { returnTo: data.returnTo }
        const session = await store.finish(flow.id, flow.proof, identity)
        if (!session) throw expiredLogin()
        const { returnTo, token, maxAge } = session
        return { returnTo, session: { token, maxAge } }
      },
    }
    this.web = new WebAuthorizationAdapter(services)
  }

  logout(request: AuthorizationRequest<AuthorizationScene.Web>) {
    return this.web.logout(request)
  }

  async beginWeb(request: AuthorizationRequest<AuthorizationScene.Web>): Promise<
    | { kind: 'ready'; returnTo: string; response: AuthorizationResponse }
    | {
        kind: 'login_required'
        flow: WebLogin
        response: AuthorizationResponse
      }
  > {
    const decision = await this.web.check(request)
    if (decision.kind === 'ready') {
      return { kind: 'ready', returnTo: decision.params.returnTo, response: await this.reuseWebSession(decision) }
    }

    const { returnTo } = decision.params
    const { challenge, binding } = await this.store.begin({ returnTo })
    return {
      kind: 'login_required',
      flow: { challenge, binding, returnTo, identity: null },
      response: {
        status: 200,
        headers: { 'cache-control': ['no-store'], 'set-cookie': flowCookies(challenge, binding) },
        body: { ok: true, loginRequired: true, loginChallenge: challenge },
      },
    }
  }

  async resolveWebContinuation(request: AuthorizationRequest<AuthorizationScene.Web>) {
    const decision = await this.web.check(request)
    if (decision.kind === 'login_required') return decision
    const { view } = await this.reuseWebSession(decision)
    if (!view) throw new Error('Expected a Web continuation view')
    return { kind: 'ready' as const, view }
  }

  async readWebLogin(challenge: string, headers: Headers): Promise<WebLogin> {
    const binding = readCookie(headers, flowCookieName(challenge))
    const flow = binding && (await this.store.read(challenge, binding))
    if (!flow) throw expiredLogin()
    return { challenge, binding, ...flow }
  }

  async completeVerifiedWebLogin(challenge: string, headers: Headers) {
    const flow = await this.readWebLogin(challenge, headers)
    if (!flow.identity) throw expiredLogin()
    return this.completeWebLogin(flow, flow.identity)
  }

  async holdWebLogin({ challenge, binding }: WebLogin, identity: VerifiedLoginProof) {
    if (!(await this.store.hold(challenge, binding, identity))) throw expiredLogin()
  }

  async completeWebLogin({ challenge, binding, returnTo }: WebLogin, identity: VerifiedLoginProof) {
    const applied = await this.web.applyAuthorization(
      { returnTo },
      { identity, flow: { id: challenge, proof: binding } },
    )
    const response = this.web.buildResponse(applied)
    response.headers['set-cookie'] = [...(response.headers['set-cookie'] ?? []), ...flowCookies(challenge, '', 0)]
    return response
  }

  findWebIdentity(headers: Headers): Promise<VerifiedIdentity | null> {
    const token = readCookie(headers, sessionCookieName)
    return token ? this.store.findSession(token) : Promise.resolve(null)
  }

  readEpoch(userId: string) {
    return this.store.readEpoch(userId)
  }

  revokeUser(userId: string) {
    return this.store.revokeUser(userId)
  }

  private async reuseWebSession({ params, identity }: Extract<CheckDecision<{ returnTo: string }>, { kind: 'ready' }>) {
    const applied = await this.web.applyAuthorization(params, { identity, flow: null })
    return this.web.buildResponse(applied)
  }
}

const authCenterService = defineService('authCenter', {
  inject: ['ioredis'],
  setup: ctx => new AuthCenter(new RedisWebAuthorizationStore(ctx.ioredis)),
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly authCenter: InferService<typeof authCenterService>
  }
}

export { authCenterService }
