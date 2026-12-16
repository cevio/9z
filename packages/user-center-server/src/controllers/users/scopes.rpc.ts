import { RpcMode } from '@ainess/rpc'
import { userScopesPath } from '@9z/user-center-shared'
import { accountManagement, respond } from '../../http/account-route.js'
import { targetSchema, changeSchema } from '../../models/user-scopes.model.js'

const changes = changeSchema.omit({ actorId: true })
export default accountManagement(
  userScopesPath,
  ['GET', 'PATCH'],
  async (ctx, { method, rawQuery, body }, call, actorId) => {
    if (method === 'PATCH') {
      const update = changes.parse(body)
      return respond(200, await ctx.models.userScopes.change({ ...update, actorId }, call))
    }
    const target = targetSchema.parse({ actorId, userId: rawQuery.userId?.[0] })
    return respond(200, await ctx.models.userScopes.inspect(target, call))
  },
  RpcMode.ServerStream,
)
