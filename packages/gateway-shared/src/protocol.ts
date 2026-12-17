import { gatewayNamespacePattern } from './paths.js'
import { isRscIdentifier } from '@ainess/rsc/manifest'
import { z } from 'zod'

const utf8 = new TextDecoder('utf-8', { fatal: true })
const encoder = new TextEncoder()

export function encodeJson(value: unknown): Uint8Array<ArrayBuffer> {
  const json = JSON.stringify(value)
  if (json === undefined) throw new TypeError('Expected a JSON value')
  return encoder.encode(json)
}

export function decodeJson(bytes: Uint8Array): unknown {
  return JSON.parse(utf8.decode(bytes)) as unknown
}

export async function* rpcFrames(bytes: Uint8Array, limit: number, signal: AbortSignal) {
  for (let offset = 0; offset < bytes.byteLength; offset += limit) {
    signal.throwIfAborted()
    yield bytes.subarray(offset, offset + limit)
  }
}

function codec<Output>(schema: z.ZodType<Output>) {
  return {
    encode(value: Output) {
      return encodeJson(schema.parse(value))
    },
    decode(bytes: Uint8Array) {
      return schema.parse(decodeJson(bytes))
    },
  }
}

const json = z.json()
export type JsonValue = z.infer<typeof json>
export type FieldValues = Record<string, string[]>

export function joinCookieHeaders(values?: readonly string[]): string {
  return values?.join('; ') ?? ''
}

export function readCookie(cookie: string | null, name: string): string | undefined {
  const prefix = `${name}=`
  return cookie
    ?.split(';')
    .map(value => value.trim())
    .find(value => value.startsWith(prefix))
    ?.slice(prefix.length)
}

export function allowsSameOriginRequest({ origin, 'sec-fetch-site': site }: FieldValues) {
  // Browser-generated Fetch Metadata proves same origin even when Gateway is behind TLS termination.
  if (!site) return !origin
  return (
    site.length === 1 &&
    site[0] === 'same-origin' &&
    (!origin || (origin.length === 1 && URL.parse(origin[0])?.origin === origin[0]))
  )
}

// Returning the input preserves literal JSON keys such as "__proto__".
const jsonValue = z.custom<JsonValue>(value => json.safeParse(value).success)
export const namespaceSchema = z.string().regex(gatewayNamespacePattern)
export const httpMethodSchema = z.string().regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u, 'Expected an HTTP method token')

function fieldMap(name: z.ZodString, value: z.ZodString) {
  const entries = z.array(z.tuple([name, z.array(value)]))
  return z.custom<FieldValues>(map => {
    if (!map || typeof map !== 'object') return false
    const prototype: unknown = Object.getPrototypeOf(map)
    return (prototype === null || prototype === Object.prototype) && entries.safeParse(Object.entries(map)).success
  })
}

const fieldValues = fieldMap(z.string(), z.string())
const headerValue = z.string().regex(/^[\t\x20-\x7e\x80-\xff]*$/u)
const headers = fieldMap(httpMethodSchema, headerValue)
const request = {
  namespace: namespaceSchema,
  method: httpMethodSchema,
  path: z.string(),
  requestTarget: z.string().startsWith('/'),
  rawQuery: fieldValues,
  headers,
  requestId: z.string().min(1),
}

export async function readUpload(input: AsyncIterable<Uint8Array>, size: number) {
  const bytes = new Uint8Array(size)
  let offset = 0
  for await (const frame of input) {
    if (offset + frame.byteLength > size) throw new RangeError('Invalid upload length')
    bytes.set(frame, offset)
    offset += frame.byteLength
  }
  if (offset !== size) throw new RangeError('Invalid upload length')
  return bytes
}

const uploadFile = z.strictObject({
  fieldName: z.string(),
  originalName: z.string(),
  mediaType: z.string().optional(),
  sizeBytes: z.number().int().nonnegative(),
})
const upload = z.strictObject({ fields: fieldValues, files: z.array(uploadFile) })

export type UploadRef = z.infer<typeof uploadFile>
export type ViewRequestInput = Omit<ViewRequest, 'kind'>
export type HomRequestInput = ViewRequestInput &
  ({ body?: JsonValue; upload?: never } | { body?: never; upload: z.infer<typeof upload> })
export type HomRequest = HomRequestInput & { kind: 'hom' }

export const homRequestSchema: z.ZodType<HomRequest> = z.union([
  z.strictObject({ kind: z.literal('hom'), ...request, body: jsonValue.optional() }),
  z.strictObject({ kind: z.literal('hom'), ...request, upload }),
])

export const homResponseSchema = z.strictObject({
  status: z.number().int().min(200).max(599),
  headers: headers.optional(),
  body: jsonValue.optional(),
})

export type HomResponse = z.infer<typeof homResponseSchema>
const homRequestCodec = codec(homRequestSchema)
export const decodeHomRequest = homRequestCodec.decode
export function encodeHomRequest(request: HomRequestInput) {
  return homRequestCodec.encode({ ...request, kind: 'hom' })
}
export const { encode: encodeHomResponse, decode: decodeHomResponse } = codec(homResponseSchema)

const rscId = z.string().refine(isRscIdentifier, 'Expected an RSC identifier')
export const viewTargetSchema = z.strictObject({ moduleId: rscId, buildId: rscId, entryId: rscId })

export const viewRequestSchema = z.strictObject({ kind: z.literal('view'), ...request })
export const gatewayRequestSchema = z.union([viewRequestSchema, homRequestSchema])
export type GatewayRequest = z.infer<typeof gatewayRequestSchema>
export const decodeGatewayRequest = codec(gatewayRequestSchema).decode
// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject controls in HTTP Location values.
const redirectLocationPattern = /^[^\u0000-\u001f\u007f]+$/u
export const viewRedirectSchema = z.strictObject({
  status: z.literal([301, 302, 303, 307, 308]),
  location: z.string().regex(redirectLocationPattern),
  headers: z
    .strictObject({
      'set-cookie': z.array(headerValue).optional(),
      'cache-control': z.tuple([z.literal('no-store')]).optional(),
    })
    .optional(),
})

export type ViewTarget = z.infer<typeof viewTargetSchema>
export type ViewRequest = z.infer<typeof viewRequestSchema>
export type ViewSlot = { target: ViewTarget; input?: JsonValue; context?: JsonValue }
const viewRequestCodec = codec(viewRequestSchema)
export const decodeViewRequest = viewRequestCodec.decode
export function encodeViewRequest(request: ViewRequestInput) {
  return viewRequestCodec.encode({ ...request, kind: 'view' })
}

export const gatewayService = 'gateway'

// The first frame describes an attachment or carries a regular HOM failure.
export const maxDownloadBytes = 32 * 1024 * 1024
const attachment = z.strictObject({
  status: z.literal(200),
  type: z.string().regex(/^[\w.+-]+\/[\w.+-]+$/u),
  fallback: z.string().regex(/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/u),
  filename: z
    .string()
    .min(1)
    .max(255)
    .refine(name => !/[\\/\p{Cc}\p{Cs}]/u.test(name)),
  length: z.int().positive().max(maxDownloadBytes),
})
const stream = attachment
  .extend({
    streamed: z.literal(true),
    inline: z.boolean(),
    status: z.literal([200, 206]),
    length: z.int().positive(),
    etag: z
      .string()
      .regex(/^"[!#-~]*"$/u)
      .optional(),
    range: z.strictObject({ start: z.int().nonnegative(), total: z.int().positive() }).optional(),
    acceptRanges: z.boolean().optional(),
  })
  .refine(({ status, range, length }) => (status === 206 ? !!range && range.start + length <= range.total : !range))
export const downloadMetadata = z.union([attachment, stream])
export type HomDownload =
  | (z.output<typeof stream> & { bytes: AsyncIterable<Uint8Array> })
  | { fallback: string; type: string; filename: string; bytes: Uint8Array }

export async function* downloadFrames(result: HomDownload | Uint8Array, limit: number, signal: AbortSignal) {
  signal.throwIfAborted()
  if (result instanceof Uint8Array) {
    yield result
    return
  }
  if ('streamed' in result) {
    const { bytes, ...metadata } = result
    yield encodeJson(stream.parse(metadata))
    signal.throwIfAborted()
    for await (const chunk of bytes) {
      yield* rpcFrames(chunk, limit, signal)
      signal.throwIfAborted()
    }
    return
  }
  const { type, filename, bytes, fallback } = result
  yield encodeJson(downloadMetadata.parse({ status: 200, type, filename, fallback, length: bytes.byteLength }))
  yield* rpcFrames(bytes, limit, signal)
}
