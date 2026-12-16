import { respond } from '../../http/account-route.js'
import { managePasskeys, passkeyOptions } from '../../http/passkey-route.js'
import { passkeySchemas } from '../../models/passkey.model.js'

export default managePasskeys('register', async (ctx, data, call) => {
  const result = await ctx.models.userPasskeys.register(passkeySchemas.register.parse(data), call)
  return result.options ? passkeyOptions(result.options) : respond(200, { ok: true, key: result.key })
})
