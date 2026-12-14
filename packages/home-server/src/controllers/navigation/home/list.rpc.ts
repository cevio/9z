import { encodeJson } from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode, rpcPayloadLimit } from '@ainess/rpc'
import type {} from '../../../models/front-navigation.model.js'

const list: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    if (data.byteLength !== 0) throw new RpcError('INVALID_ARGUMENT', 'Homepage navigation listing expects no body')
    const snapshots = await ctx.models.frontNavigation.list(null, { caller: null, signal })
    const result = encodeJson(snapshots)
    if (result.byteLength > rpcPayloadLimit()) {
      throw new RpcError('RESOURCE_EXHAUSTED', 'Homepage navigation snapshots too large')
    }
    return result
  },
})

export default list
