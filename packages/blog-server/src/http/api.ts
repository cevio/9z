import { delegatedIdentity } from '@9z/auth-center-shared/access'
import { getUserScopes } from '@9z/user-center-shared/scopes'
import {
  allowsSameOriginRequest,
  definePublicHOMController,
  encodeHomResponse,
  readUpload,
  type HomRequest,
  type JsonValue,
} from '@9z/gateway-shared'
import type { ModelOperation } from '@ainess/model'
import { RpcMode } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { BlogError, MissingScope, requireManagement, type Viewer } from '../models/operations.js'
import { viewer } from './viewer.js'

type Access = { kind: 'public' } | { kind: 'admin' } | { kind: 'scoped'; scope: string }
type Call = { signal: AbortSignal; caller: Viewer }
const status = {
  invalid: 400,
  cursor: 400,
  missing: 404,
  forbidden: 403,
  unauthorized: 401,
  blocked: 409,
  conflict: 409,
  unavailable: 503,
}
export function response(status: number, body: JsonValue, challenge?: string) {
  return encodeHomResponse({
    status,
    body,
    headers: { 'cache-control': ['no-store'], ...(challenge && { 'www-authenticate': [challenge] }) },
  })
}
export function api(
  methods: string[],
  handle: (ctx: Context, request: HomRequest, call: Call, input?: AsyncIterable<Uint8Array>) => Promise<Uint8Array>,
  access: Access = { kind: 'public' },
  mode: RpcMode.Unary | RpcMode.ServerStream | RpcMode.ClientStream = RpcMode.Unary,
) {
  return definePublicHOMController(ctx => ({
    mode,
    async handle({ data, signal, input }) {
      if (!methods.includes(data.method)) return response(404, { error: 'missing' })
      const bearer = data.headers.authorization
      if (bearer === undefined && data.method !== 'GET' && !allowsSameOriginRequest(data.headers))
        return response(403, { error: 'origin' })
      try {
        let caller: Viewer
        if (bearer !== undefined) {
          if (access.kind !== 'scoped') throw new BlogError('unauthorized')
          const identity = await delegatedIdentity(ctx.micro, bearer, access.scope, signal).catch(() => {
            throw new BlogError('unavailable')
          })
          if (!identity) return response(401, { error: 'unauthorized' }, 'Bearer error="invalid_token"')
          caller = { userId: identity.userId, scopes: identity.scopes }
        } else {
          caller = await viewer(ctx, data, signal, access.kind !== 'public')
          if (access.kind === 'scoped' && caller?.userId && !caller.isAdmin) {
            const groups = await getUserScopes(ctx.micro, caller.userId, [access.scope], { signal }).catch(() => {
              throw new BlogError('unavailable')
            })
            caller = { ...caller, scopes: groups?.flatMap(group => group.permissions.map(item => item.scope)) ?? [] }
          }
        }
        if (access.kind !== 'public') requireManagement(caller, access.kind === 'scoped' ? access.scope : undefined)
        return await handle(ctx, data, { caller, signal }, input)
      } catch (error) {
        signal.throwIfAborted()
        if (error instanceof z.ZodError || error instanceof SyntaxError) return response(400, { error: 'invalid' })
        if (error instanceof BlogError) {
          const challenge =
            bearer && error instanceof MissingScope
              ? `Bearer error="insufficient_scope", scope="${error.scope}"`
              : undefined
          return response(
            status[error.code],
            { error: error.code, ...(error.audit && { audit: error.audit }) },
            challenge,
          )
        }
        ctx.logger.error('Blog request failed', error instanceof Error ? error.name : 'unknown')
        return response(500, { error: 'internal' })
      }
    },
  }))
}

const upload = z.strictObject({
  fields: z.strictObject({ fields: z.tuple([z.string()]) }),
  files: z.tuple([z.object({ fieldName: z.literal('content'), sizeBytes: z.int().nonnegative().max(4000000) })]),
})
async function markdownInput(request: HomRequest, stream?: AsyncIterable<Uint8Array>) {
  const {
    fields,
    files: [file],
  } = upload.parse(request.upload)
  const input = z.record(z.string(), z.unknown()).parse(JSON.parse(fields.fields[0]))
  if (!stream || 'content' in input) throw new BlogError('invalid')
  try {
    const bytes = await readUpload(stream, file.sizeBytes)
    const content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    return { ...input, content }
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) throw new BlogError('invalid')
    throw error
  }
}

export const created = ({ id }: { id: string }) => response(201, { id })
export const changed = ({ id }: { id: string }) => response(200, { id })
export const result = (value: JsonValue) => response(200, value)

type ManagementOptions = { scope?: string } & (
  | { body?: 'markdown'; mode?: never }
  | { mode: RpcMode.ServerStream; body?: never }
)

export function managementApi<S extends z.ZodType, Output>(
  select: (models: Context['models']) => ModelOperation<S, Viewer, Output>,
  reply: (item: Output) => Uint8Array,
  { scope, body, mode }: ManagementOptions = {},
) {
  return api(
    ['POST'],
    async (ctx, data, call, input) => {
      if (Object.keys(data.rawQuery).length) throw new BlogError('invalid')
      const operation = select(ctx.models)
      const value = body === 'markdown' ? await markdownInput(data, input) : data.body
      return reply(await operation(operation.inputSchema.parse(value), call))
    },
    scope ? { kind: 'scoped', scope } : { kind: 'admin' },
    body === 'markdown' ? RpcMode.ClientStream : mode,
  )
}
