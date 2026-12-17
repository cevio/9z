import { decodeAdminAccounts, encodeAdminAccounts } from '@9z/user-center-shared/users'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode } from '@ainess/rpc'
import { verifyIdentity } from '../../clients/authorization-client.js'
import type {} from '../../models/user-profile.model.js'

const accounts: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    const { cookie, ...query } = decodeAdminAccounts(data)
    const identity = await verifyIdentity(ctx.micro, cookie, signal)
    if (!identity) return encodeAdminAccounts(null)
    return encodeAdminAccounts(
      await ctx.models.userProfile.adminAccounts({ userId: identity.userId, query }, { caller: null, signal }),
    )
  },
})
export default accounts
