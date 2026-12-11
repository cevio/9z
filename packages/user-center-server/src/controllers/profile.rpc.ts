import { loginChallengeSchema } from '@9z/auth-center-shared'
import { isLoginExpired } from '@9z/auth-center-shared/failure'
import { joinCookieHeaders } from '@9z/gateway-shared'
import { authorizationClient, AuthorizationCallError } from '../clients/authorization-client.js'
import { accountSubmission, respond, respondAuthorization } from '../http/account-route.js'
import { validatedProfileToken } from '../http/profile-grant.js'
import { accountSchemas } from '../models/account.model.js'

const profileSchema = accountSchemas.completeProfile
  .omit({ token: true, expectedUserId: true })
  .extend({ loginChallenge: loginChallengeSchema.optional() })

export default accountSubmission('profile', async (ctx, { body, headers }, call) => {
  const token = validatedProfileToken(headers)
  if (!token) return respond(401, { error: '请登录后继续完善资料。' })

  const { loginChallenge: challenge, ...input } = profileSchema.parse(body)
  const flow = challenge ? { challenge, cookie: joinCookieHeaders(headers.cookie) } : null
  const authorize = authorizationClient(ctx.micro, call.signal)
  const previous = flow ? await authorize('inspect', { ...flow, requireVerified: true }) : null
  await ctx.models.userAccount.completeProfile({ ...input, token, expectedUserId: previous?.userId ?? undefined }, call)
  if (flow) {
    try {
      return respondAuthorization(await authorize('apply', { flow }))
    } catch (error) {
      if (!(error instanceof AuthorizationCallError)) throw error
      const { status, code } = error.failure
      if (status !== 503 && status !== 504 && !isLoginExpired(status, code)) throw error
    }
  }
  // The Model has consumed this grant. A newer flow may already own the browser cookie.
  return respond(200, { ok: true })
})
