import { requestAuthorization } from '@9z/auth-center-shared'
import {
  allowsSameOriginRequest,
  definePublicHOMController,
  encodeHomResponse,
  joinCookieHeaders,
  type GatewayRequest,
  type HomRequest,
  type JsonValue,
} from '@9z/gateway-shared'
import { getUserLevel, canAccessControl } from '@9z/user-center-shared/users'
import type { ModelOperation } from '@ainess/model'
import { RpcMode } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { ResourcesError } from '../models/errors.js'
import type { Actor } from '../models/management.model.js'

export const statuses = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  INVALID: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  LIMIT_REACHED: 409,
  UNAVAILABLE: 503,
}
function response(status: number, body: JsonValue) {
  return encodeHomResponse({ status, body, headers: { 'cache-control': ['private, no-store'] } })
}
export async function identity(ctx: Context, data: GatewayRequest, signal: AbortSignal) {
  const cookie = joinCookieHeaders(data.headers.cookie)
  if (!cookie) return null
  const result = await requestAuthorization(ctx.micro, 'identity', { cookie }, signal)
  if (!result.ok) throw new ResourcesError('UNAVAILABLE')
  const userId = result.value?.userId
  if (!userId) return null
  const level = await getUserLevel(ctx.micro, userId, { signal })
  if (!canAccessControl(level)) throw new ResourcesError('FORBIDDEN')
  return { cookie, caller: { userId, level } }
}
type Mode = RpcMode.Unary | RpcMode.ServerStream | RpcMode.Bidi
type Action = (ctx: Context, body: unknown, signal: AbortSignal, request: HomRequest) => Promise<unknown>
function route(action: Action, mode: Mode) {
  return (ctx: Context) => {
    const handle = async ({ data, signal }: { data: HomRequest; signal: AbortSignal }) => {
      try {
        if (data.method !== 'POST') return response(405, { error: '请使用 POST。' })
        if (
          data.upload ||
          data.requestTarget.includes('?') ||
          data.headers['content-type']?.[0]?.split(';')[0].trim().toLowerCase() !== 'application/json'
        )
          throw new ResourcesError('INVALID')
        const result = await action(ctx, data.body, signal, data)
        return response(200, { data: result as JsonValue })
      } catch (error) {
        signal.throwIfAborted()
        if (error instanceof z.ZodError)
          return response(400, {
            code: 'INVALID',
            error: '请检查提交的字段。',
            field: error.issues[0]?.path.join('.') ?? '',
          })
        if (error instanceof ResourcesError)
          return response(statuses[error.code], { code: error.code, error: error.message })
        ctx.logger.error('Resource request failed', error instanceof Error ? error.name : 'unknown')
        return response(503, { code: 'UNAVAILABLE', error: '请求未完成，请重新查询后再试。' })
      }
    }
    if (mode === RpcMode.Bidi)
      return definePublicHOMController(() => ({ mode: RpcMode.Bidi, maxJsonBytes: 256 * 1024, handle }))(ctx)
    return definePublicHOMController(() => ({ mode, handle }))(ctx)
  }
}
export const publicLinks = route((ctx, body, signal) => {
  const links = ctx.models.resourceDirectory.links
  return links(links.inputSchema.parse(body), { caller: null, signal })
}, RpcMode.ServerStream)
export type Call = { caller: Actor; signal: AbortSignal }
export function manage(
  action: (ctx: Context, body: unknown, call: Call, cookie: string) => Promise<unknown>,
  mode: Mode = RpcMode.Unary,
) {
  return route(async (ctx, body, signal, request) => {
    if (request.headers.authorization) throw new ResourcesError('UNAUTHORIZED')
    if (!allowsSameOriginRequest(request.headers)) throw new ResourcesError('FORBIDDEN')
    const verified = await identity(ctx, request, signal)
    if (!verified) throw new ResourcesError('UNAUTHORIZED')
    return action(ctx, body, { caller: verified.caller, signal }, verified.cookie)
  }, mode)
}
export function operationApi<S extends z.ZodType, T>(
  select: (model: Context['models']['resourceManagement']) => ModelOperation<S, Actor | null, T>,
  mode?: Mode,
  committed?: (ctx: Context) => void,
) {
  return manage(async (ctx, body, call) => {
    const operation = select(ctx.models.resourceManagement)
    const result = await operation(operation.inputSchema.parse(body), call)
    committed?.(ctx)
    return result
  }, mode)
}

export function groupMutation<S extends z.ZodType, T>(
  select: (model: Context['models']['resourceManagement']) => ModelOperation<S, Actor | null, T>,
) {
  return operationApi(select, RpcMode.Unary, ctx => ctx.emit('resource/groups-changed'))
}
