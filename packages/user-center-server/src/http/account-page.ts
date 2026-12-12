import { definePageController, type DeniedPageResponse, joinCookieHeaders, type ViewRequest } from '@9z/gateway-shared'
import { userCenter, type UserCenterPage } from '@9z/user-center-shared'
import type { UserProfile } from '@9z/user-center-shared/users'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { verifyIdentity } from '../clients/authorization-client.js'
import type {} from '../services/user-center-view.service.js'

export type EditableProfile = Pick<UserProfile, 'userId' | 'nick_name' | 'avatar_url' | 'bio' | 'website_url'>
export type AccountPageView = UserCenterPage | 'login-forbidden'

type AccountPageDetails = { title: string; profile: EditableProfile }
type ResolveAccountPage = (
  ctx: Context,
  request: ViewRequest,
  returnTo: string,
  signal: AbortSignal,
) => Promise<DeniedPageResponse | AccountPageDetails | undefined>

export async function accountPageIdentity(ctx: Context, request: ViewRequest, signal: AbortSignal) {
  const cookie = joinCookieHeaders(request.headers.cookie)
  if (!cookie) return null
  // Login and registration profile completion remain usable during a temporary authorization outage.
  return verifyIdentity(ctx.micro, cookie, signal).catch((error: unknown) => {
    if (error instanceof RpcError && (error.code === 'UNAVAILABLE' || error.code === 'DEADLINE_EXCEEDED')) return null
    throw error
  })
}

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

    const { target, render } = ctx.userCenterView.account
    const input = { page, returnTo, ...(details && { profile: details.profile }) }
    return {
      status,
      title: `${details?.title ?? title} · 个人网站`,
      target,
      openStream: () => render({ target, input, context: null, identifierPrefix: '0', signal }),
    }
  })
}
