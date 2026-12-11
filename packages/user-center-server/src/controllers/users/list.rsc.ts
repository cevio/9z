import { adminPagePath, listAdminNavigation } from '@9z/admin-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { definePageController, joinCookieHeaders } from '@9z/gateway-shared'
import { userCenter, userCenterUsersListPath } from '@9z/user-center-shared'
import { RpcError } from '@ainess/rpc'
import { AuthorizationCallError, authorizationClient } from '../../clients/authorization-client.js'
import { adminUserListSchema } from '../../models/user-profile.model.js'
import type {} from '../../services/admin-users-view.service.js'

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
  const identity = cookie
    ? await authorizationClient(ctx.micro, signal)('identity', { cookie }).catch((error: unknown) => {
        if (error instanceof AuthorizationCallError) {
          if (error.failure.status === 503) throw new RpcError('UNAVAILABLE', error.message, { cause: error })
          if (error.failure.status === 504) throw new RpcError('DEADLINE_EXCEEDED', error.message, { cause: error })
        }
        throw error
      })
    : undefined
  if (!identity) {
    return {
      status: 302,
      location: authStartLocation(AuthorizationScene.Web, data.requestTarget),
      headers: { 'cache-control': ['no-store'] },
    }
  }
  const [page = '1', ...extra] = data.rawQuery.page ?? []
  if (extra.length || !/^[1-9]\d*$/u.test(page)) return { status: 400 }
  const input = adminUserListSchema.safeParse({ userId: identity.userId, page: Number(page) })
  if (!input.success) return { status: 400 }
  const result = await ctx.models.userProfile.listForAdmin(input.data, { caller: null, signal })
  if (!result) return { status: 403 }
  const { account, ...list } = result

  const { target, render } = ctx.userCenterAdminUsersView
  return {
    status: 200,
    title: '用户列表 · 后台管理',
    target,
    async openStream() {
      const navigation = await listAdminNavigation(ctx.micro, { signal })
      return render({
        target,
        input: { account, actorId: input.data.userId, list, navigation },
        context: null,
        identifierPrefix: '0',
        signal,
      })
    },
  }
})
