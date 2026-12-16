import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { homeMemberAccount, resolveHome } from '@9z/home-shared'
import { userCenterPagePath } from '@9z/user-center-shared'
import { accountPage, accountPageIdentity } from '../http/account-page.js'
import { passkeyOwner, passkeyPageOrigin } from '../http/passkey-route.js'

export default accountPage('profile', '个人信息', async (ctx, request, _returnTo, signal) => {
  const identity = await accountPageIdentity(ctx, request, signal)
  if (!identity) {
    return {
      status: 302,
      location: authStartLocation(AuthorizationScene.Web, userCenterPagePath('profile')),
      headers: { 'cache-control': ['no-store'] },
    }
  }
  const lookup = { userId: identity.userId }
  const call = { caller: null, signal }
  const owner = passkeyOwner(identity, passkeyPageOrigin(ctx, request))
  const [profile, account, { site, links }, passkeys] = await Promise.all([
    ctx.models.userProfile.getProfile(lookup, call),
    ctx.models.userProfile.getAccount(lookup, call),
    resolveHome(ctx.micro, { signal }),
    owner ? ctx.models.userPasskeys.list(owner, call) : undefined,
  ])
  if (!profile || !account) return { status: 403 }
  const { userId, nick_name, avatar_url, bio, website_url } = profile
  return {
    title: site.name,
    links,
    account: homeMemberAccount(account),
    ...(passkeys && { passkeys }),
    profile: { userId, nick_name, avatar_url, bio, website_url },
  }
})
