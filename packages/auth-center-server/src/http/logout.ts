import { type FieldValues, type HomRequest, type HomResponse, joinCookieHeaders } from '@9z/gateway-shared'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import type {} from '../models/web-authorization.model.js'
import { AuthorizationError } from '../protocol/authorization-error.js'
import { authCenter, webAuthorizationRequest } from '@9z/auth-center-shared'
import { AuthorizationScene, authLogoutOperation } from '@9z/auth-center-shared/scene'

const logoutQuery = z.strictObject({
  scene: z.tuple([z.literal(AuthorizationScene.Web)]),
  returnTo: z.tuple([z.string()]).optional(),
})

function failure(status: number, error: string): HomResponse {
  return { status, body: { error }, headers: { 'cache-control': ['no-store'] } }
}

function allowsLogout({ origin, 'sec-fetch-site': site }: FieldValues) {
  // Browser-generated Fetch Metadata proves same origin even when Gateway is behind TLS termination.
  if (!site) return !origin
  return (
    site.length === 1 &&
    site[0] === 'same-origin' &&
    (!origin || (origin.length === 1 && URL.parse(origin[0])?.origin === origin[0]))
  )
}

export async function handleLogout(ctx: Context, request: HomRequest, signal: AbortSignal): Promise<HomResponse> {
  if (request.namespace !== authCenter || request.path !== authLogoutOperation) return failure(404, '接口不存在。')
  if (!allowsLogout(request.headers)) return failure(403, '请从站内发起退出请求。')

  const query = logoutQuery.safeParse(request.rawQuery)
  if (!query.success || request.body !== undefined || request.upload !== undefined) {
    return failure(400, '请在查询参数中提供退出场景和可选的跳转地址。')
  }
  const input = webAuthorizationRequest.safeParse({
    scene: query.data.scene[0],
    params: { returnTo: query.data.returnTo?.[0] },
    cookie: joinCookieHeaders(request.headers.cookie),
  })
  if (!input.success) return failure(400, '退出请求参数不正确。')

  try {
    const { status, body, headers } = await ctx.models.webAuthorization.logout(input.data, { caller: null, signal })
    return { status, body, headers }
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error
    return failure(error.status, error.message)
  }
}
