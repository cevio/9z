import { authContinueLocation } from '@9z/auth-center-shared'
import { accountPage, accountPageIdentity } from '../http/account-page.js'

export default accountPage('login', '登录账号', async (ctx, request, returnTo, signal) => {
  if (!(await accountPageIdentity(ctx, request, signal))) return
  return {
    status: 302,
    location: authContinueLocation(returnTo),
    headers: { 'cache-control': ['no-store'] },
  }
})
