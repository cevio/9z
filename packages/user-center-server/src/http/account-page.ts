import { definePageController, type DeniedPageResponse, type ViewRequest } from '@9z/gateway-shared'
import { userCenter, type UserCenterPage } from '@9z/user-center-shared'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '../services/account-view.service.js'

type PageRedirect = (
  ctx: Context,
  request: ViewRequest,
  returnTo: string,
  signal: AbortSignal,
) => Promise<DeniedPageResponse | undefined>

export function accountPage(page: UserCenterPage, title: string, redirect?: PageRedirect) {
  return definePageController(ctx => async ({ data, signal }) => {
    if (data.namespace !== userCenter || data.path !== page || (data.method !== 'GET' && data.method !== 'HEAD')) {
      return { status: 404 }
    }
    const returnTo = data.rawQuery.returnTo?.[0] ?? ''
    const result = await redirect?.(ctx, data, returnTo, signal)
    if (result) return result

    const { target, render } = ctx.userCenterView
    return {
      status: 200,
      title: `${title} · 个人网站`,
      target,
      openStream: () => render({ target, input: { page, returnTo }, context: null, identifierPrefix: '0', signal }),
    }
  })
}
