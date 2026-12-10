import { accountRoute, isEmailOnlyRequest, respond } from '../http/account-route.js'
import { accountSchemas } from '../models/account.model.js'

export default accountRoute('forgot-password', '找回密码', async (ctx, { body }, call) => {
  const account = ctx.models.userAccount
  if (isEmailOnlyRequest(body)) {
    await account.sendResetCode(accountSchemas.sendResetCode.parse(body), call)
  } else {
    await account.resetPassword(accountSchemas.resetPassword.parse(body), call)
  }
  return respond(200, { ok: true })
})
