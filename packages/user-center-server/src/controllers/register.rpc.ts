import { accountSubmission, isEmailOnlyRequest, respond } from '../http/account-route.js'
import { grantedProfileHeaders } from '../http/profile-grant.js'
import { accountSchemas } from '../models/account.model.js'

export default accountSubmission('register', async (ctx, { body }, call) => {
  const account = ctx.models.userAccount
  if (isEmailOnlyRequest(body)) {
    const retryAfter = await account.sendRegistrationCode(accountSchemas.sendRegistrationCode.parse(body), call)
    return respond(200, { ok: true }, { 'retry-after': [String(retryAfter)] })
  }
  const { profileToken } = await account.register(accountSchemas.register.parse(body), call)
  return respond(200, { ok: true }, grantedProfileHeaders(profileToken))
})
