import { site } from '@9z/home-shared/site'
import { encodeJson } from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode, rpcPayloadLimit } from '@ainess/rpc'

const resolve: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    if (data.byteLength) throw new RpcError('INVALID_ARGUMENT', 'Homepage resolution expects no body')
    const result = encodeJson({ site: ctx.businessConfigs.read(site), ...(await ctx.homePageCache.read(signal)) })
    if (result.byteLength > rpcPayloadLimit())
      throw new RpcError('RESOURCE_EXHAUSTED', 'Homepage exceeds the RPC frame size')
    return result
  },
})
export default resolve
