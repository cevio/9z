import {
  type AuthorizationFailure,
  authCenter,
  decodeAuthorizationResult,
  encodeAuthorizationCommand,
  type WebAuthorizationAction,
  type WebAuthorizationInput,
  webAuthorizationMethod,
} from '@9z/auth-center-server/protocol'
import type { MicroClient } from '@ainess/micro'
import { RpcError } from '@ainess/rpc'

export class AuthorizationCallError extends Error {
  constructor(readonly failure: AuthorizationFailure) {
    super(failure.message)
    this.name = 'AuthorizationCallError'
  }
}

export function authorizationClient(micro: MicroClient, signal?: AbortSignal) {
  return async function request<A extends WebAuthorizationAction>(action: A, input: WebAuthorizationInput<A>) {
    const command = encodeAuthorizationCommand(action, input)
    const reply = await micro
      .request(authCenter, webAuthorizationMethod, command, { signal })
      .catch((error: unknown) => {
        if (error instanceof RpcError && error.code === 'UNAVAILABLE') {
          throw new AuthorizationCallError({ status: 503, message: '授权服务暂不可用，请稍后重试。' })
        }
        if (error instanceof RpcError && error.code === 'DEADLINE_EXCEEDED') {
          throw new AuthorizationCallError({ status: 504, message: '授权服务响应超时，请稍后重试。' })
        }
        throw error
      })
    let result: ReturnType<typeof decodeAuthorizationResult<A>>
    try {
      result = decodeAuthorizationResult(action, reply)
    } catch (cause) {
      throw new RpcError('INTERNAL', 'Invalid authorization response', { cause })
    }
    if (!result.ok) throw new AuthorizationCallError(result.error)
    return result.value
  }
}
