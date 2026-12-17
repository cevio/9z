import { userLevelPath } from '@9z/user-center-shared'
import { accountManagement, respond } from '../../http/account-route.js'
import { accountSchemas } from '../../models/account.model.js'

const inputSchema = accountSchemas.setLevel.omit({ actorId: true })
export default accountManagement(userLevelPath, 'PATCH', async (ctx, { body }, call, actorId) => {
  const input = inputSchema.parse(body)
  await ctx.models.userAccount.setLevel({ ...input, actorId }, call)
  return respond(200, { ok: true, level: input.level })
})
