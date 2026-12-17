import {
  definePublicHOMController,
  encodeHomResponse,
  joinCookieHeaders,
  type HomRequest,
  type JsonValue,
} from '@9z/gateway-shared'
import type { ModelOperation } from '@ainess/model'
import type { Identity } from '../models/resume.model.js'
import { RpcMode } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import type { z } from 'zod'
import { ResumeError } from '../models/errors.js'
import { RESUME_ERROR_CODES } from '../protocol/contracts.js'
import { identity, expectedRecord } from './identity.js'
import type {} from '../services/origin.service.js'

const statuses = {
  unauthorized: 401,
  forbidden: 403,
  conflict: 409,
  precondition: 412,
  invalid: 400,
  'not-found': 404,
  unavailable: 503,
  origin: 403,
}
function response(status: number, body: JsonValue) {
  return encodeHomResponse({ status, body, headers: { 'cache-control': ['private, no-store'] } })
}
export function failure(kind: keyof typeof statuses, error: string) {
  return response(statuses[kind], { code: RESUME_ERROR_CODES[kind], error })
}
export function problem(error: unknown, signal: AbortSignal) {
  signal.throwIfAborted()
  if (error instanceof ResumeError) return failure(error.kind, error.message)
  return failure('unavailable', '服务暂时不可用，请稍后重试')
}
export function parseInput<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const input = schema.safeParse(body)
  if (!input.success) throw new ResumeError('invalid', '请检查提交的内容')
  return input.data
}
type Access = 'public' | 'owner' | 'admin'
type Mode = RpcMode.Unary | RpcMode.ServerStream | RpcMode.Bidi
export function operationApi<S extends z.ZodType, Output>(
  access: Access,
  select: (models: Context['models']) => ModelOperation<S, Identity, Output>,
  mode?: Mode,
) {
  return api(
    access,
    ({ ctx, caller, signal }, body) => {
      const operation = select(ctx.models)
      return operation(parseInput(operation.inputSchema, body), { caller, signal })
    },
    mode,
  )
}
export type RequestContext = { ctx: Context; signal: AbortSignal; caller: Identity; cookie: string }
type Action = (call: RequestContext, body: unknown) => Promise<unknown>
export function api(access: Access, action: Action, mode: Mode = RpcMode.Unary) {
  return (ctx: Context) => {
    async function handle({ data, signal }: { data: HomRequest; signal: AbortSignal }) {
      try {
        const origin = data.headers.origin
        if (origin?.length !== 1 || origin[0] !== ctx.resumeOrigin.origin) return failure('origin', '请求来源不允许')
        if (
          data.method !== 'POST' ||
          data.requestTarget.includes('?') ||
          data.upload ||
          data.headers['content-type']?.[0]?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
        )
          return failure('invalid', '请求格式错误')
        const caller = access === 'public' ? null : await identity(ctx, data, signal, access === 'admin')
        if (access !== 'public' && !caller) return failure('unauthorized', '请先登录')
        if (access === 'admin' && !caller?.isAdmin) return failure('forbidden', '无权访问')
        if (access === 'owner' && caller)
          caller.expectedResumeId = expectedRecord(caller.userId, data.headers['if-match'])
        const value = await action({ ctx, signal, caller, cookie: joinCookieHeaders(data.headers.cookie) }, data.body)
        return response(200, { code: 0, data: value as JsonValue })
      } catch (error) {
        return problem(error, signal)
      }
    }
    if (mode === RpcMode.Bidi)
      return definePublicHOMController(() => ({ mode: RpcMode.Bidi, maxJsonBytes: 512 * 1024, handle }))(ctx)
    return definePublicHOMController(() => ({ mode, handle }))(ctx)
  }
}
