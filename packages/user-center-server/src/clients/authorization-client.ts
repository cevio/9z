import {
  type AuthorizationFailure,
  authCenter,
  decodeAuthorizationResult,
  encodeAuthorizationCommand,
  type WebAuthorizationAction,
  type WebAuthorizationInput,
  webAuthorizationMethod,
} from '@9z/auth-center-shared'
import type { MicroClient } from '@ainess/micro'
import { RpcError } from '@ainess/rpc'

export class AuthorizationCallError extends Error {
  constructor(readonly failure: AuthorizationFailure) {
    super(failure.message)
    this.name = 'AuthorizationCallError'
  }
}

async function requestAuthorization<A extends WebAuthorizationAction>(
  micro: MicroClient,
  action: A,
  input: WebAuthorizationInput<A>,
  signal?: AbortSignal,
) {
  const command = encodeAuthorizationCommand(action, input)
  const reply = await micro.request(authCenter, webAuthorizationMethod, command, { signal })
  try {
    return decodeAuthorizationResult(action, reply)
  } catch (cause) {
    throw new RpcError('INTERNAL', 'Invalid authorization response', { cause })
  }
}

export async function verifyIdentity(micro: MicroClient, cookie: string, signal: AbortSignal) {
  const result = await requestAuthorization(micro, 'identity', { cookie }, signal)
  if (result.ok) return result.value
  const { status, message } = result.error
  if (status === 503) throw new RpcError('UNAVAILABLE', message)
  if (status === 504) throw new RpcError('DEADLINE_EXCEEDED', message)
  throw new AuthorizationCallError(result.error)
}

export function authorizationClient(micro: MicroClient, signal?: AbortSignal) {
  return async function request<A extends WebAuthorizationAction>(action: A, input: WebAuthorizationInput<A>) {
    const result = await requestAuthorization(micro, action, input, signal).catch((error: unknown) => {
      if (error instanceof RpcError && error.code === 'UNAVAILABLE') {
        throw new AuthorizationCallError({ status: 503, message: '授权服务暂不可用，请稍后重试。' })
      }
      if (error instanceof RpcError && error.code === 'DEADLINE_EXCEEDED') {
        throw new AuthorizationCallError({ status: 504, message: '授权服务响应超时，请稍后重试。' })
      }
      throw error
    })
    if (!result.ok) throw new AuthorizationCallError(result.error)
    return result.value
  }
}
