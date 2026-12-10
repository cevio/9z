import { decodeHomRequest, encodeViewResolution, type HomRequest } from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'
import type {} from '../models/web-authorization.model.js'
import { AuthorizationError } from '../protocol/authorization-error.js'
import { authCenter, webAuthorizationInputs } from '../protocol/authorization-protocol.js'
import { AuthorizationScene, authStartLocation } from '../protocol/authorization-scene.js'
import type {} from '../services/continuation-view.service.js'

const continuation: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    signal.throwIfAborted()
    let request: HomRequest
    try {
      request = decodeHomRequest(data)
    } catch (cause) {
      throw new RpcError('INVALID_ARGUMENT', 'Invalid Auth Center continuation request', { cause })
    }

    if (request.requestTarget.startsWith('/-/')) throw new RpcError('NOT_FOUND')
    if (request.body !== undefined || request.upload !== undefined) throw new RpcError('INVALID_ARGUMENT')
    if (request.namespace !== authCenter || request.path !== 'continue') return encodeViewResolution({ status: 404 })

    try {
      const input = webAuthorizationInputs.check.parse({
        scene: AuthorizationScene.Web,
        params: { returnTo: request.rawQuery.returnTo?.[0] || undefined },
        cookie: (request.headers.cookie ?? []).join('; '),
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
})

export default continuation
