import { adminPagePath, listAdminNavigation } from '@9z/admin-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { configsService, settingsPath } from '@9z/configs-shared'
import { definePageController, joinCookieHeaders } from '@9z/gateway-shared'
import { optionalFrontNavigation } from '@9z/home-shared'
import { readSidebarOpen } from '@9z/ui-shared/sidebar-cookie'
import { getUserAccount } from '@9z/user-center-shared/users'
import { currentAdmin } from '../http/admin.js'
import type {} from '../services/configs-view.service.js'

const activePath = adminPagePath(configsService, settingsPath)
export default definePageController(ctx => async ({ data, signal }) => {
  if (
    data.namespace !== configsService ||
    data.path !== settingsPath ||
    data.requestTarget.split('?', 1)[0] !== activePath ||
    !['GET', 'HEAD'].includes(data.method)
  )
    return { status: 404 }
  const cookie = joinCookieHeaders(data.headers.cookie)
  const caller = await currentAdmin(ctx.micro, cookie, signal)
  if (!caller)
    return {
      status: 302,
      location: authStartLocation(AuthorizationScene.Web, data.requestTarget),
      headers: { 'cache-control': ['no-store'] },
    }
  if (!caller.isSuperAdmin) return { status: 403 }
  const [account, navigation, frontNavigation, records] = await Promise.all([
    getUserAccount(ctx.micro, cookie, { signal }),
    listAdminNavigation(ctx.micro, { signal }),
    optionalFrontNavigation(ctx.micro, { signal }),
    ctx.models.configDirectory.list(null, { caller, signal }),
  ])
  if (!account) return { status: 403 }
  const { target, render } = ctx.configsView.settings
  return {
    status: 200,
    title: '设置 · 后台',
    target,
    async openStream() {
      return render({
        target,
        identifierPrefix: '0',
        context: null,
        signal,
        input: { sidebarOpen: readSidebarOpen(cookie), activePath, navigation, frontNavigation, account, records },
      })
    },
  }
})
