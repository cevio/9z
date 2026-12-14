import { getHomeLayout, homeContributions, homeLinks, listFrontNavigation } from '@9z/home-shared'
import { definePageController, joinCookieHeaders } from '@9z/gateway-shared'
import { getUserAccount } from '@9z/user-center-shared/users'
import { redirectToAdminSignIn } from '../http/admin-page-access.js'
import { controlOverviewTitle } from '../services/control-shell.service.js'

export default definePageController(ctx => async ({ data, signal }) => {
  const cookie = joinCookieHeaders(data.headers.cookie)
  const account = await getUserAccount(ctx.micro, cookie, { signal })
  if (!account) return redirectToAdminSignIn(data.requestTarget)

  const { target, render } = ctx.controlShell.overview
  return {
    status: 200,
    title: controlOverviewTitle,
    target,
    async openStream() {
      const [navigation, layout, front] = await Promise.all([
        ctx.models.adminNavigation.list(null, { caller: null, signal }),
        getHomeLayout(ctx.micro, { signal }),
        listFrontNavigation(ctx.micro, { signal }),
      ])
      const contributions = homeContributions(front).map(({ namespace, id, title }) => ({ namespace, id, title }))
      return render({
        target,
        identifierPrefix: '0',
        input: { account, navigation, layout, contributions, links: homeLinks(front) },
        context: null,
        signal,
      })
    },
  }
})
