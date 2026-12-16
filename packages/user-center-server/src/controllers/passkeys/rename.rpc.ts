import { respond } from '../../http/account-route.js'
import { managePasskeys } from '../../http/passkey-route.js'
import { passkeySchemas } from '../../models/passkey.model.js'

export default managePasskeys('rename', async (ctx, data, call) => {
  await ctx.models.userPasskeys.rename(passkeySchemas.rename.parse(data), call)
  return respond(200, { ok: true })
})
