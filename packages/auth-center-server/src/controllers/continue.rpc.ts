import { definePublicHOMController, encodeViewResolution, joinCookieHeaders } from '@9z/gateway-shared'
import { RpcMode } from '@ainess/rpc'
import type {} from '../models/web-authorization.model.js'
import { AuthorizationError } from '../protocol/authorization-error.js'
import { authCenter, webAuthorizationInputs } from '@9z/auth-center-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import type {} from '../services/continuation-view.service.js'

export default definePublicHOMController(
  ctx => ({
    mode: RpcMode.Unary,
    async handle({ data: request, signal }) {
      signal.throwIfAborted()
      if (request.namespace !== authCenter || request.path !== 'continue') return encodeViewResolution({ status: 404 })

      try {
        const input = webAuthorizationInputs.check.parse({
          scene: AuthorizationScene.Web,
          params: { returnTo: request.rawQuery.returnTo?.[0] || undefined },
          cookie: joinCookieHeaders(request.headers.cookie),
        })
        const result = await ctx.models.webAuthorization.resolveContinuation(input, { caller: null, signal })
        if (result.kind === 'login_required') {
          return encodeViewResolution({
            status: 302,
            location: authStartLocation(AuthorizationScene.Web, result.params.returnTo),
            headers: { 'cache-control': ['no-store'] },
          })
        }
        return encodeViewResolution({
          status: 200,
          title: '已登录 · 个人网站',
          slots: [{ target: ctx.continuationView.target, input: result.view }],
        })
      } catch (error) {
        if (error instanceof AuthorizationError && error.status === 400) return encodeViewResolution({ status: 404 })
        throw error
      }
    },
  }),
  'view',
)
