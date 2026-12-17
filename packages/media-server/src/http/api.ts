import { requestAuthorization } from '@9z/auth-center-shared'
import {
  allowsSameOriginRequest,
  joinCookieHeaders,
  definePublicHOMController,
  encodeHomResponse,
  readUpload,
  type JsonValue,
  type GatewayRequest,
  type HomRequest,
  type HomDownload,
  type FieldValues,
} from '@9z/gateway-shared'
import { getUserLevel } from '@9z/user-center-shared/users'
import type { ModelOperation } from '@ainess/model'
import { RpcMode } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { maxChunkSize } from '../protocol/media.js'
import { MediaError, idInput, type Actor } from '../models/access.js'

export async function identity(ctx: Context, data: GatewayRequest, signal: AbortSignal) {
  const cookie = joinCookieHeaders(data.headers.cookie)
  if (!cookie) return null
  const result = await requestAuthorization(ctx.micro, 'identity', { cookie }, signal)
  if (!result.ok) throw new MediaError(503, '暂时无法验证身份')
  const userId = result.value?.userId
  if (!userId) return null
  const level = await getUserLevel(ctx.micro, userId, { signal })
  if (level === null) return null
  return { cookie, caller: { userId, level }, signal }
}
export type Session = NonNullable<Awaited<ReturnType<typeof identity>>>
export function failure(ctx: Context, cause: unknown, signal: AbortSignal) {
  signal.throwIfAborted()
  if (cause instanceof MediaError) return cause
  if (cause instanceof z.ZodError) return new MediaError(400, '请检查输入内容')
  ctx.logger.error('Media request failed', cause instanceof Error ? cause.name : 'unknown')
  return new MediaError(503, '请求未完成，请稍后再试')
}
function response(status: number, body: JsonValue, headers: FieldValues = {}) {
  return encodeHomResponse({ status, body, headers: { 'cache-control': ['private, no-store'], ...headers } })
}
function rejected(ctx: Context, error: unknown, signal: AbortSignal) {
  const { status, message, total } = failure(ctx, error, signal)
  return response(status, { error: message }, total ? { 'content-range': [`bytes */${total}`] } : undefined)
}
function invalid(): never {
  throw new MediaError(400, '无效的请求参数')
}
async function authenticated(ctx: Context, request: HomRequest, signal: AbortSignal) {
  if (request.headers.authorization) throw new MediaError(401, '请先登录')
  const session = await identity(ctx, request, signal)
  if (!session) throw new MediaError(401, '请先登录')
  return session
}
function validatePost(request: HomRequest) {
  if (request.method !== 'POST') throw new MediaError(405, '请使用 POST')
  if (!allowsSameOriginRequest(request.headers)) throw new MediaError(403, '禁止跨站请求')
  if (request.requestTarget.includes('?')) invalid()
}
type JsonAction = (ctx: Context, body: unknown, session: Session) => Promise<unknown>
export function api(action: JsonAction) {
  return definePublicHOMController(ctx => ({
    mode: RpcMode.ServerStream,
    async handle({ data, signal }) {
      try {
        validatePost(data)
        if (data.upload || data.headers['content-type']?.[0].split(';')[0].trim().toLowerCase() !== 'application/json')
          invalid()
        const session = await authenticated(ctx, data, signal)
        const result = await action(ctx, data.body, session)
        return response(200, { data: result as JsonValue })
      } catch (error) {
        return rejected(ctx, error, signal)
      }
    },
  }))
}
export function operationApi<S extends z.ZodType, T>(
  select: (m: Context['models']['mediaLibrary']) => ModelOperation<S, Actor, T>,
) {
  return api((ctx, body, { caller, signal }) => {
    const op = select(ctx.models.mediaLibrary)
    return op(op.inputSchema.parse(body), { caller, signal })
  })
}
export const uploadChunk = definePublicHOMController(ctx => ({
  mode: RpcMode.ClientStream,
  async handle({ data, signal, input }) {
    try {
      validatePost(data)
      const { caller } = await authenticated(ctx, data, signal)
      const { upload } = data
      if (
        !input ||
        !upload ||
        upload.files.length !== 1 ||
        upload.files[0].fieldName !== 'file' ||
        Object.keys(upload.fields).length !== 3
      )
        invalid()
      const { sizeBytes } = upload.files[0]
      if (sizeBytes > maxChunkSize) throw new MediaError(413, '分片过大')
      const { id, offset, sha256 } = upload.fields
      if (id?.length !== 1 || offset?.length !== 1 || sha256?.length !== 1 || !/^(0|[1-9]\d*)$/u.test(offset[0]))
        invalid()
      const { access, append } = ctx.models.mediaLibrary
      const call = { caller, signal }
      await access({}, call)
      const bytes = await readUpload(input, sizeBytes)
      const args = append.inputSchema.parse({ id: id[0], offset: Number(offset[0]), sha256: sha256[0], bytes })
      return response(200, { data: await append(args, call) })
    } catch (error) {
      return rejected(ctx, error, signal)
    }
  },
}))
export function queryId(data: GatewayRequest) {
  const { id } = data.rawQuery
  if (Object.keys(data.rawQuery).length !== 1 || id?.length !== 1) invalid()
  return idInput.parse({ id: id[0] })
}
type Kind = Parameters<Context['models']['mediaLibrary']['content']>[0]['kind']
export function binary(kind: Kind) {
  return definePublicHOMController(ctx => ({
    mode: RpcMode.ServerStream,
    binary: true as const,
    async handle({ data, signal }): Promise<HomDownload | Uint8Array> {
      try {
        if (data.method !== 'GET' && data.method !== 'HEAD') throw new MediaError(405, '请使用 GET 或 HEAD')
        const { content, publicOwner } = ctx.models.mediaLibrary
        const input = queryId(data)
        let caller: Actor
        if (kind === 'public') {
          const userId = await publicOwner(input, { caller: null, signal })
          const level = await getUserLevel(ctx.micro, userId, { signal })
          if (level === null) throw new MediaError(404, '文件不存在')
          caller = { userId, level }
        } else {
          caller = (await authenticated(ctx, data, signal)).caller
          const site = data.headers['sec-fetch-site']
          const direct = !data.headers.origin && site?.length === 1 && site[0] === 'none'
          if (!direct && !allowsSameOriginRequest(data.headers)) throw new MediaError(403, '禁止外部加载')
        }
        const result = await content(
          { ...input, kind, range: data.headers.range?.join(','), head: data.method === 'HEAD' },
          { caller, signal },
        )
        return { ...result, streamed: true, status: result.range ? 206 : 200 }
      } catch (error) {
        if (kind === 'public' && error instanceof MediaError && (error.status === 403 || error.status === 404))
          return response(404, { error: '文件不存在' })
        return rejected(ctx, error, signal)
      }
    },
  }))
}
