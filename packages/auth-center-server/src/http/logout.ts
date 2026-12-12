import { allowsSameOriginRequest, type HomRequest, type HomResponse } from '@9z/gateway-shared'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import type {} from '../models/web-authorization.model.js'
import { AuthorizationError } from '../protocol/authorization-error.js'
import { authCenter } from '@9z/auth-center-shared'
import { AuthorizationScene, authLogoutOperation } from '@9z/auth-center-shared/scene'
import { webAuthorizationInput } from './authorization-start.js'

const logoutQuery = z.strictObject({
  scene: z.tuple([z.literal(AuthorizationScene.Web)]),
  returnTo: z.tuple([z.string()]).optional(),
})

function failure(status: number, error: string): HomResponse {
  return { status, body: { error }, headers: { 'cache-control': ['no-store'] } }
}

export async function handleLogout(ctx: Context, request: HomRequest, signal: AbortSignal): Promise<HomResponse> {
  if (request.namespace !== authCenter || request.path !== authLogoutOperation) return failure(404, '接口不存在。')
  if (!allowsSameOriginRequest(request.headers)) return failure(403, '请从站内发起退出请求。')

  const query = logoutQuery.safeParse(request.rawQuery)
  if (!query.success || request.body !== undefined || request.upload !== undefined) {
    return failure(400, '请在查询参数中提供退出场景和可选的跳转地址。')
  }
  const input = webAuthorizationInput(request.headers, query.data.returnTo?.[0])
  try {
    const { status, body, headers } = await ctx.models.webAuthorization.logout(input, { caller: null, signal })
    return { status, body, headers }
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error
    return failure(error.status, error.message)
  }
}
