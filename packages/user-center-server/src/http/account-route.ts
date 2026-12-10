import type { AuthorizationResponse } from '@9z/auth-center-shared'
import {
  definePublicHOMController,
  encodeHomResponse,
  encodeViewResolution,
  type FieldValues,
  type HomRequest,
  type JsonValue,
  type ViewRequest,
  type ViewResolution,
} from '@9z/gateway-shared'
import type { ModelCall } from '@ainess/model'
import { RpcMode } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { ZodError } from 'zod'
import { AuthorizationCallError } from '../clients/authorization-client.js'
import { AccountError } from '../models/account.model.js'
import type {} from '../services/account-view.service.js'
import { userCenter, type UserCenterPage } from '@9z/user-center-shared'

type AccountCall = ModelCall<null> & { signal: AbortSignal }
type SubmitForm = (ctx: Context, request: HomRequest, call: AccountCall) => Promise<Uint8Array>
type ResolvePage = (
  ctx: Context,
  request: ViewRequest,
  returnTo: string,
  signal: AbortSignal,
) => Promise<ViewResolution | undefined>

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

export function accountRoute(page: UserCenterPage, title: string, submit: SubmitForm, resolvePage?: ResolvePage) {
  return definePublicHOMController(ctx => ({
    mode: RpcMode.Unary,
    async handle({ data: request, signal }) {
      signal.throwIfAborted()
      if (request.namespace !== userCenter || request.path !== page) {
        return request.kind === 'hom' ? respond(404, { error: '页面不存在。' }) : encodeViewResolution({ status: 404 })
      }

      if (request.kind === 'view') {
        if (request.method !== 'GET' && request.method !== 'HEAD') return encodeViewResolution({ status: 404 })
        const returnTo = request.rawQuery.returnTo?.[0] ?? ''
        const resolution = await resolvePage?.(ctx, request, returnTo, signal)
        return encodeViewResolution(
          resolution ?? {
            status: 200,
            title: `${title} · 个人网站`,
            slots: [{ target: ctx.userCenterView.target, input: { page, returnTo } }],
          },
        )
      }

      if (request.method !== 'POST') return respond(405, { error: '请使用 POST。' }, { allow: ['POST'] })
      try {
        return await submit(ctx, request, { caller: null, signal })
      } catch (error) {
        if (error instanceof AuthorizationCallError) {
          const { status, message, code } = error.failure
          return respond(status, { error: message, ...(code && { code }) })
        }
        if (error instanceof AccountError) {
          return respond(
            error.status,
            { error: error.message, ...(error.field && { field: error.field }) },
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
