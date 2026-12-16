import { definePublicHOMController, encodeHomResponse } from '@9z/gateway-shared'
import { RpcMode } from '@ainess/rpc'
import { handleLogout } from '../http/logout.js'

export default definePublicHOMController(ctx => ({
  mode: RpcMode.Unary,
  async handle({ data: request, signal }) {
    if (request.method !== 'DELETE') return encodeHomResponse({ status: 405, headers: { allow: ['DELETE'] } })
    if (request.headers.authorization !== undefined) return encodeHomResponse({ status: 401 })
    return encodeHomResponse(await handleLogout(ctx, request, signal))
  },
}))
