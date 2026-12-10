import type { RpcCallOptions } from '@ainess/rpc'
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

// Returning the input preserves literal JSON keys such as "__proto__".
const jsonValue = z.custom<JsonValue>(value => json.safeParse(value).success)
export const namespaceSchema = z.string().regex(/^(?!\.{1,2}$)[A-Za-z0-9._~-]+$/u)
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

// biome-ignore lint/suspicious/noControlCharactersInRegex: File keys must use portable path components.
const uploadKeySegment = /^[^<>:"\\|?*\u0000-\u001f\u007f]+$/u
const deviceName = /^(?:CON|PRN|AUX|NUL|(?:COM|LPT)[1-9¹²³])(?:\.|$)/iu
const uploadFileKey = z
  .string()
  .refine(
    key =>
      key
        .split('/')
        .every(segment => uploadKeySegment.test(segment) && !/[. ]$/u.test(segment) && !deviceName.test(segment)),
    'Expected a portable path relative to the shared upload directory',
  )

const uploadFile = z.strictObject({
  fileKey: uploadFileKey,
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
const viewSlot = z.strictObject({
  target: viewTargetSchema,
  input: jsonValue.optional(),
  context: jsonValue.optional(),
})

export const viewRequestSchema = z.strictObject({ kind: z.literal('view'), ...request })
const gatewayRequestSchema = z.union([viewRequestSchema, homRequestSchema])
export type GatewayRequest = z.infer<typeof gatewayRequestSchema>
export const decodeGatewayRequest = codec(gatewayRequestSchema).decode
// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject controls in HTTP Location values.
const redirectLocationPattern = /^[^\u0000-\u001f\u007f]+$/u

export const viewResolutionSchema = z.union([
  z.strictObject({
    status: z.literal(200),
    slots: z.array(viewSlot),
    title: z.string().optional(),
  }),
  z.strictObject({ status: z.literal(400) }),
  z.strictObject({ status: z.literal(404) }),
  z.strictObject({
    status: z.literal([301, 302, 303, 307, 308]),
    location: z.string().min(1).regex(redirectLocationPattern),
    headers: z
      .strictObject({
        'set-cookie': z.array(headerValue).optional(),
        'cache-control': z.tuple([z.literal('no-store')]).optional(),
      })
      .optional(),
  }),
])

export type ViewTarget = z.infer<typeof viewTargetSchema>
export type ViewRequest = z.infer<typeof viewRequestSchema>
export type ViewSlot = z.infer<typeof viewSlot>
export type ViewResolution = z.infer<typeof viewResolutionSchema>
const viewRequestCodec = codec(viewRequestSchema)
export const decodeViewRequest = viewRequestCodec.decode
export function encodeViewRequest(request: ViewRequestInput) {
  return viewRequestCodec.encode({ ...request, kind: 'view' })
}
export const { encode: encodeViewResolution, decode: decodeViewResolution } = codec(viewResolutionSchema)

export const frontNavigationService = 'gateway'
export const frontNavigationPublishMethod = '~.navigation.home.publish'
export const frontNavigationListMethod = '~.navigation.home.list'

function isRelativePath(path: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Reject ASCII controls and whitespace in URL paths.
  if (/^(?:\/\/|[A-Za-z][A-Za-z0-9+.-]*:)|[\\\u0000-\u0020\u007f]/u.test(path)) return false
  const [pathname] = path.split(/[?#]/u, 1)
  return !pathname.split('/').some(part => /^\.{1,2}$/u.test(part.replace(/%2e/giu, '.')))
}

const navigationEntry = z
  .strictObject({
    id: z.string().min(1),
    title: z.string().min(1),
    path: z.string().min(1).refine(isRelativePath, 'Expected a namespace-relative path').optional(),
    order: z.number().optional(),
    rsc: viewTargetSchema.optional(),
  })
  .refine(entry => entry.path !== undefined || entry.rsc !== undefined, 'Expected a path or an RSC target')

export const frontNavigationSchema = z.strictObject({
  namespace: namespaceSchema,
  revision: z.number().int().nonnegative(),
  entries: z.array(navigationEntry),
})
export type FrontNavigationEntry = z.infer<typeof navigationEntry>
export type FrontNavigation = z.infer<typeof frontNavigationSchema>
export const { encode: encodeFrontNavigation, decode: decodeFrontNavigation } = codec(frontNavigationSchema)
export const { decode: decodeFrontNavigationList } = codec(z.array(frontNavigationSchema))

type CallOptions = Pick<RpcCallOptions, 'signal' | 'timeoutMs'>
interface MicroRequest {
  request(service: string, method: string, data?: Uint8Array, options?: CallOptions): Promise<Uint8Array>
}

export async function registerFrontNavigation(
  micro: MicroRequest,
  contribution: FrontNavigation,
  options?: CallOptions,
): Promise<void> {
  await micro.request(
    frontNavigationService,
    frontNavigationPublishMethod,
    encodeFrontNavigation(contribution),
    options,
  )
}

export async function listFrontNavigation(micro: MicroRequest, options?: CallOptions): Promise<FrontNavigation[]> {
  return decodeFrontNavigationList(
    await micro.request(frontNavigationService, frontNavigationListMethod, undefined, options),
  )
}
