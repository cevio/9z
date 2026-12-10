import type { AuthorizationResponse } from '@9z/auth-center-server/protocol'
import {
  decodeHomRequest,
  encodeHomResponse,
  encodeViewResolution,
  type FieldValues,
  type HomRequest,
  type JsonValue,
  type ViewResolution,
} from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import type { ModelCall } from '@ainess/model'
import { RpcError, RpcMode } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { ZodError } from 'zod'
import { AuthorizationCallError } from '../clients/authorization-client.js'
import { AccountError } from '../models/account.model.js'
import { userCenter } from '../protocol/namespace.js'
import type {} from '../services/account-view.service.js'
import type AccountPage from '../views/account-page.js'

type Page = Parameters<typeof AccountPage>[0]['input']['page']
type AccountCall = ModelCall<null> & { signal: AbortSignal }
type SubmitForm = (ctx: Context, request: HomRequest, call: AccountCall) => Promise<Uint8Array>
type ResolvePage = (
  ctx: Context,
  request: HomRequest,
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

function readRequest(data: Uint8Array) {
  try {
    return decodeHomRequest(data)
  } catch (cause) {
    throw new RpcError('INVALID_ARGUMENT', 'Invalid user center request', { cause })
  }
}

export function accountRoute(
  page: Page,
  title: string,
  submit: SubmitForm,
  resolvePage?: ResolvePage,
): MicroControllerModule {
  return ctx => ({
    mode: RpcMode.Unary,
    async handle({ data, signal }) {
      signal.throwIfAborted()
      const request = readRequest(data)
      const api = request.requestTarget.startsWith('/-/')
      if (request.namespace !== userCenter || request.path !== page) {
        return api ? respond(404, { error: '页面不存在。' }) : encodeViewResolution({ status: 404 })
      }

      if (!api) {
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
          return respond(error.status, { error: error.message, ...(error.field && { field: error.field }) })
        }
        if (error instanceof ZodError) {
          const field = error.issues[0]?.path[0]
          return respond(400, { error: '请检查表单填写是否正确。', ...(typeof field === 'string' && { field }) })
        }
        throw error
      }
    },
  })
}
