import { authContinueLocation, loginChallengeSchema } from '@9z/auth-center-shared'
import { AuthorizationScene } from '@9z/auth-center-shared/scene'
import { joinCookieHeaders } from '@9z/gateway-shared'
import { z } from 'zod'
import { authorizationClient, AuthorizationCallError } from '../clients/authorization-client.js'
import { accountRoute, respond, respondAuthorization } from '../http/account-route.js'
import { clearedProfileCookie, grantedProfileHeaders } from '../http/profile-grant.js'
import { accountSchemas } from '../models/account.model.js'

const startLogin = z.strictObject({ scene: z.enum(AuthorizationScene), params: z.unknown().optional() })
const loginSchema = accountSchemas.login.extend({ loginChallenge: loginChallengeSchema.optional() })

export default accountRoute(
  'login',
  '登录账号',
  async (ctx, { body, headers }, call) => {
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
    const { identity, profileToken } = await ctx.models.userAccount.login(credentials, call)
    if (profileToken) {
      await authorize('hold', { flow, identity })
      const grant = grantedProfileHeaders(profileToken)
      return respond(
        200,
        { ok: true, profileRequired: true, loginChallenge: flow.challenge },
        {
          ...grant,
          'set-cookie': [...(initial.response?.headers['set-cookie'] ?? []), ...grant['set-cookie']],
        },
      )
    }
    const response = await authorize('apply', { flow, identity })
    return respondAuthorization(response, clearedProfileCookie)
  },
  async (ctx, request, returnTo, signal) => {
    const cookie = joinCookieHeaders(request.headers.cookie)
    if (!cookie) return
    try {
      const identity = await authorizationClient(ctx.micro, signal)('identity', { cookie })
      if (identity) {
        return {
          status: 302,
          location: authContinueLocation(returnTo),
          headers: { 'cache-control': ['no-store'] },
        }
      }
    } catch (error) {
      if (
        !(error instanceof AuthorizationCallError) ||
        (error.failure.status !== 503 && error.failure.status !== 504)
      ) {
        throw error
      }
    }
  },
)
