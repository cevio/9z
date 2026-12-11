import { decodeUserLookupRequest, encodeUserProfileResult } from '@9z/user-center-shared/users'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode } from '@ainess/rpc'
import type {} from '../../models/user-profile.model.js'

const profile: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    const input = decodeUserLookupRequest(data)
    const result = await ctx.models.userProfile.getProfile(input, { caller: null, signal })
    return encodeUserProfileResult(result)
  },
})

export default profile
