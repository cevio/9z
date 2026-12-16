import { decodeJson, encodeJson, rpcFrames } from '@9z/gateway-shared/protocol'
import { scopeQuery } from '@9z/user-center-shared/scopes'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode, rpcPayloadLimit } from '@ainess/rpc'
import type {} from '../../models/user-profile.model.js'
import type {} from '../../models/user-scopes.model.js'

const consent: MicroControllerModule = ctx => ({
  mode: RpcMode.ServerStream,
  async handle({ data, signal }) {
    const query = scopeQuery.parse(decodeJson(data))
    const call = { caller: null, signal }
    const [account, groups] = await Promise.all([
      ctx.models.userProfile.getAccount({ userId: query.userId }, call),
      ctx.models.userScopes.effective(query, call),
    ])
    return rpcFrames(encodeJson(account && groups ? { email: account.email, groups } : null), rpcPayloadLimit(), signal)
  },
})
export default consent
