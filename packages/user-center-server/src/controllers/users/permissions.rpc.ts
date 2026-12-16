import { decodeJson, encodeJson, rpcFrames } from '@9z/gateway-shared/protocol'
import { scopeQuery } from '@9z/user-center-shared/scopes'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode, rpcPayloadLimit } from '@ainess/rpc'
import type {} from '../../models/user-scopes.model.js'
const controller: MicroControllerModule = ctx => ({
  mode: RpcMode.ServerStream,
  async handle({ data, signal }) {
    const query = scopeQuery.parse(decodeJson(data))
    const groups = await ctx.models.userScopes.effective(query, { caller: null, signal })
    return rpcFrames(encodeJson(groups), rpcPayloadLimit(), signal)
  },
})
export default controller
