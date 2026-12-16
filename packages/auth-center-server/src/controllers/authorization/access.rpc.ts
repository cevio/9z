import { accessRequest } from '@9z/auth-center-shared/access'
import { decodeJson, encodeJson } from '@9z/gateway-shared/protocol'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode } from '@ainess/rpc'
import type {} from '../../models/oauth.model.js'

const access: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    const input = accessRequest.parse(decodeJson(data))
    return encodeJson(await ctx.models.oauth.access(input, { caller: null, signal }))
  },
})
export default access
