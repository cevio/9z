import { decodeHomRequest, encodeViewResolution, type HomRequest } from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'
import type {} from '../models/web-authorization.model.js'
import { AuthorizationError } from '../protocol/authorization-error.js'
import { authCenter, authContinueLocation, webAuthorizationInputs } from '../protocol/authorization-protocol.js'
import { AuthorizationScene } from '../protocol/authorization-scene.js'

const loginPath = '/user-center/login'

const start: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    signal.throwIfAborted()
    let request: HomRequest
    try {
      request = decodeHomRequest(data)
    } catch (cause) {
      throw new RpcError('INVALID_ARGUMENT', 'Invalid Auth Center start request', { cause })
    }

    if (request.requestTarget.startsWith('/-/')) throw new RpcError('NOT_FOUND')
    if (request.body !== undefined || request.upload !== undefined) throw new RpcError('INVALID_ARGUMENT')
    if (request.namespace !== authCenter || request.path !== 'start') return encodeViewResolution({ status: 404 })
    const scene = request.rawQuery.scene
    if (scene?.length !== 1 || scene[0] !== AuthorizationScene.Web) return encodeViewResolution({ status: 400 })

    try {
      const input = webAuthorizationInputs.check.parse({
        scene: AuthorizationScene.Web,
        params: { returnTo: request.rawQuery.returnTo?.[0] || undefined },
        cookie: (request.headers.cookie ?? []).join('; '),
      })
      const result = await ctx.models.webAuthorization.start(input, { caller: null, signal })
      if (result.kind === 'ready') {
        return encodeViewResolution({
          status: 302,
          location: authContinueLocation(result.returnTo),
          headers: { 'cache-control': ['no-store'] },
        })
      }

      const { challenge, returnTo } = result.flow
      const query = new URLSearchParams({ loginChallenge: challenge })
      if (returnTo !== '/') query.set('returnTo', returnTo)
      return encodeViewResolution({
        status: 302,
        location: `${loginPath}?${query}`,
        headers: { 'cache-control': ['no-store'], 'set-cookie': result.response.headers['set-cookie'] },
      })
    } catch (error) {
      if (error instanceof AuthorizationError && error.status === 400) return encodeViewResolution({ status: 400 })
      throw error
    }
  },
})

export default start
