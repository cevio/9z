import { accountPage, accountPageIdentity } from '../http/account-page.js'

export default accountPage('profile', '完善资料', async (ctx, request, _returnTo, signal) => {
  const identity = await accountPageIdentity(ctx, request, signal)
  if (!identity) return
  const profile = await ctx.models.userProfile.getProfile({ userId: identity.userId }, { caller: null, signal })
  if (!profile) return { status: 403 }
  const { userId, nick_name, avatar_url, bio, website_url } = profile
  return { title: '修改个人信息', profile: { userId, nick_name, avatar_url, bio, website_url } }
})
