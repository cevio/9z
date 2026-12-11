import { joinCookieHeaders } from '@9z/gateway-shared'
import { authorizationClient, AuthorizationCallError } from '../clients/authorization-client.js'
import { accountPage } from '../http/account-page.js'

export default accountPage('profile', '完善资料', async (ctx, request, _returnTo, signal) => {
  const cookie = joinCookieHeaders(request.headers.cookie)
  if (!cookie) return
  const identity = await authorizationClient(ctx.micro, signal)('identity', { cookie }).catch((error: unknown) => {
    // The registration grant remains usable when the separate Web session service is unavailable.
    if (error instanceof AuthorizationCallError && [503, 504].includes(error.failure.status)) return null
    throw error
  })
  if (!identity) return

  const profile = await ctx.models.userProfile.getProfile({ userId: identity.userId }, { caller: null, signal })
  if (!profile) return { status: 403 }
  const { userId, nick_name, avatar_url, bio, website_url } = profile
  return { title: '修改个人信息', profile: { userId, nick_name, avatar_url, bio, website_url } }
})
