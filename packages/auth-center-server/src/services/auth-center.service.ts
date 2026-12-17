import { readCookie } from '@9z/gateway-shared/protocol'
import type { AuthorizationResponse, VerifiedIdentity, VerifiedLoginProof } from '@9z/auth-center-shared'
import { AuthorizationScene } from '@9z/auth-center-shared/scene'
import { defineService, type InferService } from '@ainess/framework'
import type {} from '@ainess/ioredis'
import type { AuthorizationRequest, CheckDecision } from '../adapters/base-authorization-adapter.js'
import { flowCookieName, flowCookie, type WebAuthorizationAdapter } from '../adapters/web-authorization-adapter.js'
import { expiredLogin } from '../protocol/authorization-error.js'
import { RedisWebAuthorizationStore } from '../stores/web-store.js'
import type {} from './web-session-settings.service.js'

type WebLogin = { challenge: string; binding: string; returnTo: string }

class AuthCenter {
  constructor(
    private readonly store: RedisWebAuthorizationStore,
    private readonly web: Pick<WebAuthorizationAdapter, 'check' | 'applyAuthorization' | 'buildResponse' | 'logout'>,
    private readonly submitPath: string,
  ) {}

  logout(request: AuthorizationRequest<AuthorizationScene.Web>) {
    return this.web.logout(request)
  }

  async beginWeb(
    request: AuthorizationRequest<AuthorizationScene.Web>,
    continuation?: string,
  ): Promise<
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
    const { challenge, binding } = await this.store.begin({ returnTo, continuation })
    return {
      kind: 'login_required',
      flow: { challenge, binding, returnTo },
      response: {
        status: 200,
        headers: { 'cache-control': ['no-store'], 'set-cookie': [flowCookie(this.submitPath, challenge, binding)] },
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
    const binding = readCookie(headers.get('cookie'), flowCookieName(challenge))
    const flow = binding && (await this.store.read(challenge, binding))
    if (!flow) throw expiredLogin()
    return { challenge, binding, ...flow }
  }

  async completeWebLogin({ challenge, binding, returnTo }: WebLogin, identity: VerifiedLoginProof) {
    const applied = await this.web.applyAuthorization(
      { returnTo },
      { identity, flow: { id: challenge, proof: binding } },
    )
    const response = this.web.buildResponse(applied)
    response.headers['set-cookie'] = [
      ...(response.headers['set-cookie'] ?? []),
      flowCookie(this.submitPath, challenge, '', 0),
    ]
    return response
  }

  async findWebIdentity(headers: Headers): Promise<VerifiedIdentity | null> {
    const decision = await this.web.check({ scene: AuthorizationScene.Web, headers })
    return decision.kind === 'ready' ? decision.identity : null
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

export function createAuthCenterService({
  createWebAdapter,
  submitPath,
}: {
  createWebAdapter(
    store: RedisWebAuthorizationStore,
    cookieDomain?: string,
  ): ConstructorParameters<typeof AuthCenter>[1]
  submitPath: string
}) {
  return defineService('authCenter', {
    inject: ['ioredis', 'webSessionSettings'],
    setup(ctx) {
      const store = new RedisWebAuthorizationStore(ctx.ioredis)
      return new AuthCenter(store, createWebAdapter(store, ctx.webSessionSettings.cookieDomain), submitPath)
    },
  })
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly authCenter: InferService<ReturnType<typeof createAuthCenterService>>
  }
}
