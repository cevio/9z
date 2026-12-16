import { pageTitle } from '@9z/home-shared/site'
import { definePageController, type DeniedPageResponse, joinCookieHeaders, type ViewRequest } from '@9z/gateway-shared'
import type { homeMemberAccount, HomePageData } from '@9z/home-shared'
import { userCenter, type UserCenterPage } from '@9z/user-center-shared'
import type { UserProfile } from '@9z/user-center-shared/users'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { verifyIdentity } from '../clients/authorization-client.js'
import type { PasskeySummary } from '../protocol/passkeys.js'
import type {} from '../services/user-center-view.service.js'

export type EditableProfile = Pick<UserProfile, 'userId' | 'nick_name' | 'avatar_url' | 'bio' | 'website_url'>
export type AccountPageView = UserCenterPage | 'login-forbidden'

export type AccountFormData = { returnTo: string; passkeysEnabled?: boolean }

export type ProfilePageData = Pick<HomePageData, 'links'> & { title: string } & {
  account: ReturnType<typeof homeMemberAccount>
  profile: EditableProfile
  passkeys?: PasskeySummary[]
}

type ResolveAccountPage = (
  ctx: Context,
  request: ViewRequest,
  returnTo: string,
  signal: AbortSignal,
) => Promise<DeniedPageResponse | ProfilePageData | AccountFormData | undefined>

export async function accountPageIdentity(ctx: Context, request: ViewRequest, signal: AbortSignal) {
  const cookie = joinCookieHeaders(request.headers.cookie)
  if (!cookie) return null
  // An unavailable authorization service cannot establish a signed-in identity.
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
    const brand = ctx.siteBrand.current
    const input =
      details && 'profile' in details
        ? { page, ...details }
        : { page, siteName: brand.name, ...(details ?? { returnTo }) }
    return {
      status,
      title: pageTitle(brand, title),
      target,
      openStream: () => render({ target, input, context: null, identifierPrefix: '0', signal }),
    }
  })
}
