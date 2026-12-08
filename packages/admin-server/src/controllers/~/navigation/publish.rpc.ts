import { decodeAdminNavigation, type AdminNavigation } from '@9z/admin-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'

const publish: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    let snapshot: AdminNavigation
    try {
      snapshot = decodeAdminNavigation(data)
    } catch (cause) {
      throw new RpcError('INVALID_ARGUMENT', 'Invalid admin navigation snapshot', { cause })
    }
    const result = await ctx.models.adminNavigation.publish(snapshot, { caller: null, signal })
    if (result === 'stale')
      throw new RpcError('INVALID_ARGUMENT', 'Navigation revision is older than the current revision')
    if (result === 'conflict') {
      throw new RpcError('INVALID_ARGUMENT', 'Navigation revision already has a different snapshot')
    }
    return new Uint8Array()
  },
})

export default publish
