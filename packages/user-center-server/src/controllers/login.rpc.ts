import { loginChallengeSchema, webAuthorizationRequest } from '@9z/auth-center-shared'
import { AuthorizationScene } from '@9z/auth-center-shared/scene'
import { joinCookieHeaders } from '@9z/gateway-shared'
import { authorizationClient } from '../clients/authorization-client.js'
import { accountSubmission, respondAuthorization } from '../http/account-route.js'
import { accountSchemas } from '../models/account.model.js'

const startLogin = webAuthorizationRequest.omit({ cookie: true })
const loginSchema = accountSchemas.login.extend({ loginChallenge: loginChallengeSchema.optional() })

export default accountSubmission('login', async (ctx, { body, headers }, call) => {
  const authorize = authorizationClient(ctx.micro, call.signal)
  const cookie = joinCookieHeaders(headers.cookie)
  if (typeof body === 'object' && body !== null && Object.hasOwn(body, 'scene')) {
    const input = startLogin.parse(body)
    const { response } = await authorize('check', { ...input, cookie })
    return respondAuthorization(response)
  }
  const { loginChallenge: challenge, ...credentials } = loginSchema.parse(body)
  const initial = challenge
    ? { kind: 'login_required' as const, flow: { challenge, cookie }, response: null }
    : await authorize('check', { scene: AuthorizationScene.Web, cookie })
  if (initial.kind === 'ready') return respondAuthorization(initial.response)

  const { flow } = initial
  if (!initial.response) await authorize('inspect', flow)
  const identity = await ctx.models.userAccount.login(credentials, call)
  return respondAuthorization(await authorize('apply', { flow, identity }))
})
