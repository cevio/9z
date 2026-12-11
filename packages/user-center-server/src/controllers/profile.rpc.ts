import { loginChallengeSchema } from '@9z/auth-center-shared'
import { isLoginExpired } from '@9z/auth-center-shared/failure'
import { type FieldValues, joinCookieHeaders } from '@9z/gateway-shared'
import { z } from 'zod'
import { authorizationClient, AuthorizationCallError } from '../clients/authorization-client.js'
import { accountSubmission, respond, respondAuthorization } from '../http/account-route.js'
import { validatedProfileToken } from '../http/profile-grant.js'
import { profileFields } from '../models/account.model.js'

const completionSchema = profileFields.extend({ loginChallenge: loginChallengeSchema.optional() })
const editSchema = profileFields.extend({ expectedUserId: z.uuid() })

function isSameOrigin({ origin, 'sec-fetch-site': site }: FieldValues) {
  if (!site) return !origin
  return (
    site.length === 1 &&
    site[0] === 'same-origin' &&
    (!origin || (origin.length === 1 && URL.parse(origin[0])?.origin === origin[0]))
  )
}

export default accountSubmission('profile', async (ctx, { body, headers }, call) => {
  const cookie = joinCookieHeaders(headers.cookie)
  const authorize = authorizationClient(ctx.micro, call.signal)
  if (!headers['if-match'] && !(body && typeof body === 'object' && Object.hasOwn(body, 'loginChallenge'))) {
    if (!isSameOrigin(headers)) return respond(403, { error: '请从站内发起修改请求。' })
    const identity = cookie && (await authorize('identity', { cookie }))
    if (!identity) return respond(401, { error: '请登录后修改个人信息。' })
    const { expectedUserId, ...input } = editSchema.parse(body)
    if (expectedUserId !== identity.userId) return respond(409, { error: '登录账号已更换，请重新加载资料。' })
    await ctx.models.userAccount.updateProfile({ ...input, userId: identity.userId }, call)
    return respond(200, { ok: true })
  }

  const token = validatedProfileToken(headers)
  if (!token) return respond(401, { error: '请登录后继续完善资料。' })

  const { loginChallenge: challenge, ...input } = completionSchema.parse(body)
  const flow = challenge ? { challenge, cookie } : null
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
