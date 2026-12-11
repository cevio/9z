import { encodeAdminNavigationList } from '@9z/admin-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode, rpcPayloadLimit } from '@ainess/rpc'

const list: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    if (data.byteLength !== 0) throw new RpcError('INVALID_ARGUMENT', 'Admin navigation listing expects no body')
    const snapshots = await ctx.models.adminNavigation.list(null, { caller: null, signal })
    const result = encodeAdminNavigationList(snapshots)
    if (result.byteLength > rpcPayloadLimit()) {
      throw new RpcError('RESOURCE_EXHAUSTED', 'Admin navigation snapshots too large')
    }
    return result
  },
})

export default list
