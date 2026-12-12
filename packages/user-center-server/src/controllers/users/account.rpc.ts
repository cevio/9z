import { decodeUserAccountRequest, encodeUserAccountResult } from '@9z/user-center-shared/users'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode } from '@ainess/rpc'
import { verifyIdentity } from '../../clients/authorization-client.js'
import type {} from '../../models/user-profile.model.js'

const account: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    const { cookie } = decodeUserAccountRequest(data)
    const identity = await verifyIdentity(ctx.micro, cookie, signal)
    if (!identity) return encodeUserAccountResult(null)
    const result = await ctx.models.userProfile.getAccount({ userId: identity.userId }, { caller: null, signal })
    return encodeUserAccountResult(result)
  },
})

export default account
