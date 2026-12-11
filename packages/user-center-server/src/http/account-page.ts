import { definePageController, type DeniedPageResponse, type ViewRequest } from '@9z/gateway-shared'
import { userCenter, type UserCenterPage } from '@9z/user-center-shared'
import type { UserProfile } from '@9z/user-center-shared/users'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '../services/account-view.service.js'

export type EditableProfile = Pick<UserProfile, 'userId' | 'nick_name' | 'avatar_url' | 'bio' | 'website_url'>
export type AccountPageView = UserCenterPage | 'login-forbidden'

type AccountPageDetails = { title: string; profile: EditableProfile }
type ResolveAccountPage = (
  ctx: Context,
  request: ViewRequest,
  returnTo: string,
  signal: AbortSignal,
) => Promise<DeniedPageResponse | AccountPageDetails | undefined>

export function accountPage(
  page: AccountPageView,
  title: string,
  resolve?: ResolveAccountPage,
  status: 200 | 403 = 200,
) {
  return definePageController(ctx => async ({ data, signal }) => {
    if (data.namespace !== userCenter || data.path !== page || (data.method !== 'GET' && data.method !== 'HEAD')) {
      return { status: 404 }
    }
    const returnTo = status === 200 ? (data.rawQuery.returnTo?.[0] ?? '') : ''
    const details = await resolve?.(ctx, data, returnTo, signal)
    if (details && 'status' in details) return details

    const { target, render } = ctx.userCenterView
    const input = { page, returnTo, ...(details && { profile: details.profile }) }
    return {
      status,
      title: `${details?.title ?? title} · 个人网站`,
      target,
      openStream: () => render({ target, input, context: null, identifierPrefix: '0', signal }),
    }
  })
}
