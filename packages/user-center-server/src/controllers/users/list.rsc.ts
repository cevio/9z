import { adminPagePath, listAdminNavigation } from '@9z/admin-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { definePageController, joinCookieHeaders } from '@9z/gateway-shared'
import { optionalFrontNavigation } from '@9z/home-shared'
import { readSidebarOpen } from '@9z/ui-shared/sidebar-cookie'
import { userCenter, userCenterUsersListPath } from '@9z/user-center-shared'
import { verifyIdentity } from '../../clients/authorization-client.js'
import { adminUserListSchema } from '../../models/user-profile.model.js'
import type {} from '../../services/user-center-view.service.js'

const usersListPath = adminPagePath(userCenter, userCenterUsersListPath)

export default definePageController(ctx => async ({ data, signal }) => {
  if (
    data.namespace !== userCenter ||
    data.path !== userCenterUsersListPath ||
    data.requestTarget.split('?', 1)[0] !== usersListPath ||
    (data.method !== 'GET' && data.method !== 'HEAD')
  ) {
    return { status: 404 }
  }
  const cookie = joinCookieHeaders(data.headers.cookie)
  const identity = cookie && (await verifyIdentity(ctx.micro, cookie, signal))
  if (!identity) {
    return {
      status: 302,
      location: authStartLocation(AuthorizationScene.Web, data.requestTarget),
      headers: { 'cache-control': ['no-store'] },
    }
  }
  const { page, limit } = data.rawQuery
  for (const values of [page, limit])
    if (values && (values.length !== 1 || !/^[1-9]\d*$/u.test(values[0]))) return { status: 400 }
  const input = adminUserListSchema.safeParse({
    userId: identity.userId,
    page: page && Number(page[0]),
    limit: limit && Number(limit[0]),
  })
  if (!input.success) return { status: 400 }
  const result = await ctx.models.userProfile.listForAdmin(input.data, { caller: null, signal })
  if (!result) return { status: 403 }
  const { account, ...list } = result

  const { target, render } = ctx.userCenterView.adminUsers
  return {
    status: 200,
    title: '用户列表 · 后台',
    target,
    async openStream() {
      const [navigation, frontNavigation] = await Promise.all([
        listAdminNavigation(ctx.micro, { signal }),
        optionalFrontNavigation(ctx.micro, { signal }),
      ])
      return render({
        target,
        input: {
          siteName: ctx.siteBrand.current.name,
          sidebarOpen: readSidebarOpen(cookie),
          account,
          actorId: input.data.userId,
          list,
          limit: input.data.limit,
          navigation,
          frontNavigation,
        },
        context: null,
        identifierPrefix: '0',
        signal,
      })
    },
  }
})
