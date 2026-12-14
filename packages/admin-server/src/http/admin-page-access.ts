import {
  authCenter,
  decodeAuthorizationResult,
  encodeAuthorizationCommand,
  webAuthorizationMethod,
} from '@9z/auth-center-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { type DeniedPageResponse, joinCookieHeaders, type PageCall } from '@9z/gateway-shared'
import { getUserAdminStatus } from '@9z/user-center-shared/users'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'

export function redirectToAdminSignIn(requestTarget: string): DeniedPageResponse {
  return {
    status: 302,
    location: authStartLocation(AuthorizationScene.Web, requestTarget),
    headers: { 'cache-control': ['no-store'] },
  }
}

export function adminPageAccess({ micro }: Context) {
  return async ({ data, signal }: PageCall): Promise<DeniedPageResponse | undefined> => {
    const denied = await adminAccess(micro, data.headers.cookie, signal)
    if (denied === 401) return redirectToAdminSignIn(data.requestTarget)
    if (denied) return { status: denied }
  }
}

export async function adminAccess(micro: Context['micro'], cookies: string[] | undefined, signal: AbortSignal) {
  const cookie = joinCookieHeaders(cookies)
  const userId = cookie ? await verifyIdentity(micro, cookie, signal) : undefined
  if (!userId) return 401
  if (!(await getUserAdminStatus(micro, userId, { signal }))) return 403
}

async function verifyIdentity(micro: Context['micro'], cookie: string, signal: AbortSignal) {
  const reply = await micro.request(
    authCenter,
    webAuthorizationMethod,
    encodeAuthorizationCommand('identity', { cookie }),
    { signal },
  )
  let result: ReturnType<typeof decodeAuthorizationResult<'identity'>>
  try {
    result = decodeAuthorizationResult('identity', reply)
  } catch (cause) {
    throw new RpcError('INTERNAL', 'Invalid authorization response', { cause })
  }
  if (!result.ok) throw new RpcError('INTERNAL', 'Authorization service could not verify the session')
  return result.value?.userId
}
