import { authContinueLocation } from '@9z/auth-center-shared'
import { accountPage, accountPageIdentity } from '../http/account-page.js'
import { passkeyPageOrigin } from '../http/passkey-route.js'

export default accountPage('login', '登录账号', async (ctx, request, returnTo, signal) => {
  if (!(await accountPageIdentity(ctx, request, signal))) {
    return passkeyPageOrigin(ctx, request) ? { returnTo, passkeysEnabled: true } : undefined
  }
  return {
    status: 302,
    location: authContinueLocation(returnTo),
    headers: { 'cache-control': ['no-store'] },
  }
})
