import { respond } from '../../http/account-route.js'
import { managePasskeys, passkeyOptions } from '../../http/passkey-route.js'
import { accountSchemas, DisabledAccountError } from '../../models/account.model.js'
import { passkeySchemas } from '../../models/passkey.model.js'

const passwordCheck = accountSchemas.login.pick({ password: true })

export default managePasskeys('verify', async (ctx, { input, ...owner }, call) => {
  const { session, origin, rpId } = owner
  let verifiedUserId: string
  if (Object.hasOwn(input, 'password')) {
    const { password } = passwordCheck.parse(input)
    const account = await ctx.models.userProfile.getAccount({ userId: session.userId }, call)
    if (!account) throw new DisabledAccountError()
    const verified = await ctx.models.userAccount.login({ email: account.email, password }, call)
    verifiedUserId = verified.userId
  } else {
    const request = passkeySchemas.authenticate.parse({ origin, rpId, context: { session }, input })
    const result = await ctx.models.userPasskeys.authenticate(request, call)
    if (result.options) return passkeyOptions(result.options)
    verifiedUserId = result.identity.userId
  }
  await ctx.models.userPasskeys.confirm({ ...owner, verifiedUserId }, call)
  return respond(200, { ok: true })
})
