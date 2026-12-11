import type { AuthorizationResponse } from '@9z/auth-center-shared'
import {
  definePublicHOMController,
  encodeHomResponse,
  type FieldValues,
  type HomRequest,
  type JsonValue,
} from '@9z/gateway-shared'
import type { ModelCall } from '@ainess/model'
import { RpcMode } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { ZodError } from 'zod'
import { AuthorizationCallError } from '../clients/authorization-client.js'
import { AccountError } from '../models/account.model.js'
import { userCenter, type UserCenterPage } from '@9z/user-center-shared'

type AccountCall = ModelCall<null> & { signal: AbortSignal }
type SubmitForm = (ctx: Context, request: HomRequest, call: AccountCall) => Promise<Uint8Array>

export function respond(status: number, body: JsonValue, headers?: FieldValues) {
  return encodeHomResponse({ status, body, headers: { 'cache-control': ['no-store'], ...headers } })
}

export function respondAuthorization({ status, body, headers }: AuthorizationResponse, extra?: FieldValues) {
  const cookies = [...(headers['set-cookie'] ?? []), ...(extra?.['set-cookie'] ?? [])]
  return respond(status, body, { ...headers, ...extra, ...(cookies.length && { 'set-cookie': cookies }) })
}

export function isEmailOnlyRequest(body: unknown) {
  return typeof body === 'object' && body !== null && Object.keys(body).length === 1 && Object.hasOwn(body, 'email')
}

export function isSameOrigin({ origin, 'sec-fetch-site': site }: FieldValues) {
  if (!site) return !origin
  return (
    site.length === 1 &&
    site[0] === 'same-origin' &&
    (!origin || (origin.length === 1 && URL.parse(origin[0])?.origin === origin[0]))
  )
}

export function accountSubmission(page: UserCenterPage, submit: SubmitForm) {
  return accountHOM(page, 'POST', submit)
}

export function accountHOM(path: string, method: 'POST' | 'PATCH', handle: SubmitForm) {
  return definePublicHOMController(ctx => ({
    mode: RpcMode.Unary,
    async handle({ data: request, signal }) {
      if (request.namespace !== userCenter || request.path !== path) return respond(404, { error: '页面不存在。' })
      if (request.method !== method) return respond(405, { error: `请使用 ${method}。` }, { allow: [method] })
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
