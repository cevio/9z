import { userCenterUserForbiddenPath } from '@9z/user-center-shared'
import { accountManagement, respond } from '../../http/account-route.js'
import { accountSchemas } from '../../models/account.model.js'

const inputSchema = accountSchemas.setForbidden.omit({ actorId: true })

export default accountManagement(userCenterUserForbiddenPath, 'PATCH', async (ctx, { body }, call, actorId) => {
  const input = inputSchema.parse(body)
  await ctx.models.userAccount.setForbidden({ ...input, actorId }, call)
  return respond(200, { ok: true, forbidden: input.forbidden })
})
