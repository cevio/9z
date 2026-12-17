import { adminOverviewPath } from '@9z/admin-shared'
import { requestAuthorization } from '@9z/auth-center-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { type DeniedPageResponse, joinCookieHeaders, type PageCall } from '@9z/gateway-shared'
import { canAccessControl, getUserLevel, isSuperAdmin } from '@9z/user-center-shared/users'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'

import { controlForbidden } from './admin-page-error.js'

export function redirectToAdminSignIn(requestTarget: string): DeniedPageResponse {
  return {
    status: 302,
    location: authStartLocation(AuthorizationScene.Web, requestTarget),
    headers: { 'cache-control': ['no-store'] },
  }
}

export function adminPageAccess(ctx: Context) {
  return async (call: PageCall) => {
    const { data, signal } = call
    const level = await controlLevel(ctx.micro, data.headers.cookie, signal)
    if (level === undefined) return redirectToAdminSignIn(data.requestTarget)
    if (!canAccessControl(level)) return { status: 403 as const }
    if (data.path === adminOverviewPath && !isSuperAdmin(level)) return controlForbidden(ctx, call)
  }
}

export async function adminAccess(micro: Context['micro'], cookies: string[] | undefined, signal: AbortSignal) {
  const level = await controlLevel(micro, cookies, signal)
  if (level === undefined) return 401
  if (!isSuperAdmin(level)) return 403
}

async function controlLevel(micro: Context['micro'], cookies: string[] | undefined, signal: AbortSignal) {
  const cookie = joinCookieHeaders(cookies)
  if (!cookie) return
  const result = await requestAuthorization(micro, 'identity', { cookie }, signal)
  if (!result.ok) throw new RpcError('INTERNAL', 'Authorization service could not verify the session')
  if (result.value) return getUserLevel(micro, result.value.userId, { signal })
}
