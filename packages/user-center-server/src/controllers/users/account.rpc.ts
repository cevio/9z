import { decodeUserAccountRequest, encodeUserAccountResult } from '@9z/user-center-shared/users'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'
import { authorizationClient, AuthorizationCallError } from '../../clients/authorization-client.js'
import type {} from '../../models/user-profile.model.js'

const account: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    const { cookie } = decodeUserAccountRequest(data)
    const identity = await authorizationClient(ctx.micro, signal)('identity', { cookie }).catch((error: unknown) => {
      if (error instanceof AuthorizationCallError) {
        if (error.failure.status === 503) throw new RpcError('UNAVAILABLE', error.message, { cause: error })
        if (error.failure.status === 504) throw new RpcError('DEADLINE_EXCEEDED', error.message, { cause: error })
      }
      throw error
    })
    if (!identity) return encodeUserAccountResult(null)
    const result = await ctx.models.userProfile.getAccount({ userId: identity.userId }, { caller: null, signal })
    return encodeUserAccountResult(result)
  },
})

export default account
