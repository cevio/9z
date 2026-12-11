import { definePageController, joinCookieHeaders } from '@9z/gateway-shared'
import { getUserAccount } from '@9z/user-center-shared/users'
import { redirectToAdminSignIn } from '../http/admin-page-access.js'
import { controlOverviewTitle } from '../services/control-shell.service.js'

export default definePageController(ctx => async ({ data, signal }) => {
  const cookie = joinCookieHeaders(data.headers.cookie)
  const account = await getUserAccount(ctx.micro, cookie, { signal })
  if (!account) return redirectToAdminSignIn(data.requestTarget)

  const target = ctx.controlShell.target()
  return {
    status: 200,
    title: controlOverviewTitle,
    target,
    async openStream() {
      const snapshots = await ctx.models.adminNavigation.list(null, { caller: null, signal })
      return ctx.controlShell.render({
        target,
        identifierPrefix: '0',
        input: { account, navigation: snapshots },
        context: null,
        signal,
      })
    },
  }
})
