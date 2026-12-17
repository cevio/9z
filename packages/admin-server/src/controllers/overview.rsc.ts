import { adminNavigationService, adminOverviewPath } from '@9z/admin-shared'
import { getHomePreview, getHomeLayout, homeContributions, listFrontNavigation } from '@9z/home-shared'
import { definePageController, joinCookieHeaders } from '@9z/gateway-shared'
import { readSidebarOpen } from '@9z/ui-shared/sidebar-cookie'
import { getUserAccount } from '@9z/user-center-shared/users'
import { redirectToAdminSignIn } from '../http/admin-page-access.js'
import { controlOverviewTitle } from '../services/control-shell.service.js'

export default definePageController(ctx => async ({ data, signal }) => {
  if (data.namespace !== adminNavigationService || data.path !== adminOverviewPath) return { status: 404 }
  const cookie = joinCookieHeaders(data.headers.cookie)
  const account = await getUserAccount(ctx.micro, cookie, { signal })
  if (!account) return redirectToAdminSignIn(data.requestTarget)

  const { target, render } = ctx.controlShell.overview
  return {
    status: 200,
    title: controlOverviewTitle,
    target,
    async openStream() {
      const [navigation, { site, ...layout }, front] = await Promise.all([
        ctx.models.adminNavigation.list(null, { caller: null, signal }),
        getHomeLayout(ctx.micro, { signal }),
        listFrontNavigation(ctx.micro, { signal }),
      ])
      const contributions = await Promise.all(
        homeContributions(front).map(async ({ namespace, id, title, rsc }) => {
          const entry = { namespace, id, title }
          try {
            const preview = await getHomePreview(ctx.micro, { namespace, id, rsc }, { signal, timeoutMs: 1200 })
            return { ...entry, preview }
          } catch {
            signal.throwIfAborted()
            return entry
          }
        }),
      )
      return render({
        target,
        identifierPrefix: '0',
        input: {
          sidebarOpen: readSidebarOpen(cookie),
          account,
          navigation,
          layout,
          site,
          contributions,
          frontNavigation: front,
        },
        context: null,
        signal,
      })
    },
  }
})
