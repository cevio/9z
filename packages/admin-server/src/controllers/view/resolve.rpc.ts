import { decodeViewRequest, encodeViewResolution, type ViewRequest } from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'

const resolve: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    let request: ViewRequest
    try {
      request = decodeViewRequest(data)
    } catch (cause) {
      throw new RpcError('INVALID_ARGUMENT', 'Invalid control view request', { cause })
    }
    const call = { caller: null, signal }
    const snapshots = await ctx.models.adminNavigation.list(null, call)
    return encodeViewResolution(await ctx.models.controlView.resolve({ request, snapshots }, call))
  },
})

export default resolve
