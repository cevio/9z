import { authContinueLocation } from '@9z/auth-center-shared'
import { joinCookieHeaders } from '@9z/gateway-shared'
import { authorizationClient, AuthorizationCallError } from '../clients/authorization-client.js'
import { accountPage } from '../http/account-page.js'

export default accountPage('login', '登录账号', async (ctx, request, returnTo, signal) => {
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
    if (!(error instanceof AuthorizationCallError) || (error.failure.status !== 503 && error.failure.status !== 504)) {
      throw error
    }
  }
})
