import { accountRoute, isEmailOnlyRequest, respond } from '../http/account-route.js'
import { accountSchemas } from '../models/account.model.js'

export default accountRoute('forgot-password', '找回密码', async (ctx, { body }, call) => {
  const account = ctx.models.userAccount
  if (isEmailOnlyRequest(body)) {
    const retryAfter = await account.sendResetCode(accountSchemas.sendResetCode.parse(body), call)
    return respond(200, { ok: true }, { 'retry-after': [String(retryAfter)] })
  }
  await account.resetPassword(accountSchemas.resetPassword.parse(body), call)
  return respond(200, { ok: true })
})
