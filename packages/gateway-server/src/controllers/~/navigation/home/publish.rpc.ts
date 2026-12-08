import { decodeFrontNavigation, encodeJson, type FrontNavigation } from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'
import '../../../../models/front-navigation.model.js'

const publish: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    let snapshot: FrontNavigation
    try {
      snapshot = decodeFrontNavigation(data)
    } catch (cause) {
      throw new RpcError('INVALID_ARGUMENT', 'Invalid homepage navigation snapshot', { cause })
    }
    const accepted = await ctx.models.frontNavigation.publish(snapshot, { caller: null, signal })
    if (!accepted) throw new RpcError('INVALID_ARGUMENT', 'Homepage navigation revision is stale or conflicts')
    return encodeJson({ revision: snapshot.revision })
  },
})

export default publish
