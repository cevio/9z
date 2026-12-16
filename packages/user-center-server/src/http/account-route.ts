import type { AuthorizationResponse } from '@9z/auth-center-shared'
import {
  allowsSameOriginRequest,
  definePublicHOMController,
  joinCookieHeaders,
  encodeHomResponse,
  type FieldValues,
  type HomRequest,
  type JsonValue,
} from '@9z/gateway-shared'
import type { ModelCall } from '@ainess/model'
import { RpcMode } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { ZodError } from 'zod'
import { AuthorizationCallError, authorizationClient } from '../clients/authorization-client.js'
import { AccountError } from '../models/account.model.js'
import { userCenter, type UserCenterPage } from '@9z/user-center-shared'

export type AccountCall = ModelCall<null> & { signal: AbortSignal }
type SubmitForm = (ctx: Context, request: HomRequest, call: AccountCall) => Promise<Uint8Array>

export function respond(status: number, body: JsonValue, headers?: FieldValues) {
  return encodeHomResponse({ status, body, headers: { 'cache-control': ['no-store'], ...headers } })
}

export function respondAuthorization({ status, body, headers }: AuthorizationResponse) {
  return respond(status, body, headers)
}

export function isEmailOnlyRequest(body: unknown) {
  return typeof body === 'object' && body !== null && Object.keys(body).length === 1 && Object.hasOwn(body, 'email')
}

export function accountSubmission(page: UserCenterPage, submit: SubmitForm) {
  return accountHOM(page, 'POST', submit)
}

export function accountManagement(
  path: string,
  method: 'PATCH' | readonly ['GET', 'PATCH'],
  handle: (ctx: Context, request: HomRequest, call: AccountCall, actorId: string) => Promise<Uint8Array>,
  mode?: RpcMode.Unary | RpcMode.ServerStream,
) {
  return accountHOM(
    path,
    method,
    async (ctx, request, call) => {
      const { headers } = request
      if (request.method === 'PATCH' && !allowsSameOriginRequest(headers))
        return respond(403, { error: '请从站内发起修改请求。' })
      const cookie = joinCookieHeaders(headers.cookie)
      const identity = cookie && (await authorizationClient(ctx.micro, call.signal)('identity', { cookie }))
      if (!identity) return respond(401, { error: '请登录后管理账号。' })
      return handle(ctx, request, call, identity.userId)
    },
    mode,
  )
}

export function accountHOM(
  path: string,
  method: 'POST' | 'PATCH' | readonly ['GET', 'PATCH'],
  handle: SubmitForm,
  mode: RpcMode.Unary | RpcMode.ServerStream = RpcMode.Unary,
) {
  return definePublicHOMController(ctx => ({
    mode,
    async handle({ data: request, signal }) {
      if (request.namespace !== userCenter || request.path !== path) return respond(404, { error: '页面不存在。' })
      const methods: readonly string[] = typeof method === 'string' ? [method] : method
      if (!methods.includes(request.method))
        return respond(405, { error: `请使用 ${methods.join(' 或 ')}。` }, { allow: [methods.join(', ')] })
      if (request.headers.authorization !== undefined) return respond(401, { error: '请使用网页登录。' })
      try {
        return await handle(ctx, request, { caller: null, signal })
      } catch (error) {
        if (error instanceof AuthorizationCallError) {
          const { status, message, code } = error.failure
          return respond(status, { error: message, ...(code && { code }) })
        }
        if (error instanceof AccountError) {
          return respond(
            error.status,
            {
              error: error.message,
              ...(error.field && { field: error.field }),
              ...(error.code && { code: error.code }),
            },
            error.retryAfter === undefined ? undefined : { 'retry-after': [String(error.retryAfter)] },
          )
        }
        if (error instanceof ZodError) {
          const field = error.issues[0]?.path[0]
          return respond(400, { error: '请检查表单填写是否正确。', ...(typeof field === 'string' && { field }) })
        }
        throw error
      }
    },
  }))
}
