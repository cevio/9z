import {
  authCenter,
  decodeAuthorizationResult,
  encodeAuthorizationCommand,
  webAuthorizationMethod,
} from '@9z/auth-center-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { type DeniedPageResponse, joinCookieHeaders, type ViewRequest } from '@9z/gateway-shared'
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
  return async ({
    data,
    signal,
  }: {
    data: ViewRequest
    signal: AbortSignal
  }): Promise<DeniedPageResponse | undefined> => {
    const cookie = joinCookieHeaders(data.headers.cookie)
    const userId = cookie ? await verifyIdentity(micro, cookie, signal) : undefined
    if (!userId) return redirectToAdminSignIn(data.requestTarget)
    if (!(await getUserAdminStatus(micro, userId, { signal }))) return { status: 403 }
  }
}

async function verifyIdentity(micro: Context['micro'], cookie: string, signal: AbortSignal) {
  const reply = await micro.request(
    authCenter,
    webAuthorizationMethod,
    encodeAuthorizationCommand('identity', { cookie }),
    {
      signal,
    },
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
