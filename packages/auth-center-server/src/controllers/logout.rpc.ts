import { decodeHomRequest, encodeHomResponse, type HomRequest } from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'
import { handleLogout } from '../http/logout.js'

const logout: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    signal.throwIfAborted()
    let request: HomRequest
    try {
      request = decodeHomRequest(data)
    } catch (cause) {
      throw new RpcError('INVALID_ARGUMENT', 'Invalid Auth Center logout request', { cause })
    }
    if (!request.requestTarget.startsWith('/-/')) throw new RpcError('NOT_FOUND')
    if (request.method !== 'DELETE') return encodeHomResponse({ status: 405, headers: { allow: ['DELETE'] } })
    return encodeHomResponse(await handleLogout(ctx, request, signal))
  },
})

export default logout
