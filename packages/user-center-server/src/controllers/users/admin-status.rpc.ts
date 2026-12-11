import { encodeJson } from '@9z/gateway-shared/protocol'
import { decodeUserLookupRequest } from '@9z/user-center-shared/users'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode } from '@ainess/rpc'
import type {} from '../../models/user-profile.model.js'

const adminStatus: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    const input = decodeUserLookupRequest(data)
    return encodeJson(await ctx.models.userProfile.isAdmin(input, { caller: null, signal }))
  },
})

export default adminStatus
