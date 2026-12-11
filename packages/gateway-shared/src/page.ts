import { addAbortListener } from 'node:events'
import { createFileRouteParser, importModules, type LoadModulesOptions, scanModules } from '@ainess/loader'
import { prepareRpcMethod, type RpcCall, RpcError, rpcPayloadLimit, RpcMode } from '@ainess/rpc'
import type { RscRenderStream } from '@ainess/rsc'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import {
  decodeGatewayRequest,
  decodeJson,
  encodeJson,
  type GatewayRequest,
  type ViewRequest,
  viewRedirectSchema,
  viewTargetSchema,
} from './protocol.js'

const pageSuccessSchema = z.strictObject({
  status: z.literal(200),
  title: z.string().optional(),
  target: viewTargetSchema,
})
const deniedPageSchema = z.union([z.strictObject({ status: z.literal([400, 403, 404]) }), viewRedirectSchema])
const pageResponseMetadataSchema = z.union([pageSuccessSchema, deniedPageSchema])
type PageResponseMetadata = z.infer<typeof pageResponseMetadataSchema>

export const pageMethodPrefix = 'view.'
export type DeniedPageResponse = z.infer<typeof deniedPageSchema>
type Awaitable<Value> = Value | Promise<Value>
type PageSuccess = z.infer<typeof pageSuccessSchema>
export type PageResponse = (PageSuccess & { stream: RscRenderStream }) | DeniedPageResponse
export type PageControllerResponse = (PageSuccess & { openStream(): Awaitable<RscRenderStream> }) | DeniedPageResponse
export type PageCall = { data: ViewRequest; signal: AbortSignal }
type PageController = (ctx: Context) => (call: PageCall) => Awaitable<PageControllerResponse>
export type PageAuthorization = (ctx: Context) => (call: PageCall) => Awaitable<DeniedPageResponse | undefined>

const pageControllers = new WeakSet<PageController>()

export function definePageController(create: PageController): PageController {
  pageControllers.add(create)
  return create
}

export function encodePageResponseMetadata(metadata: PageResponseMetadata): Uint8Array<ArrayBuffer> {
  return encodeJson(pageResponseMetadataSchema.parse(metadata))
}

function decodePageCall(call: RpcCall): PageCall {
  call.signal.throwIfAborted()
  let data: GatewayRequest
  try {
    data = decodeGatewayRequest(call.data)
  } catch (cause) {
    throw new RpcError('INVALID_ARGUMENT', 'Invalid Gateway request', { cause })
  }
  if (data.kind !== 'view') throw new RpcError('NOT_FOUND', 'Unsupported Gateway request kind')
  return { data, signal: call.signal }
}

const frameLimit = rpcPayloadLimit()

async function* streamPage(response: PageControllerResponse, { data, signal }: PageCall) {
  signal.throwIfAborted()
  if (response.status !== 200) {
    yield encodePageResponseMetadata(response)
    return
  }

  const { openStream, ...metadata } = response
  if (data.method === 'HEAD') {
    yield encodePageResponseMetadata(metadata)
    return
  }

  const stream = await openStream.call(response)
  let closing: Promise<void> | undefined
  const close = () => (closing ??= Promise.resolve().then(() => stream.close()))
  const abort = addAbortListener(signal, () => void close().catch(() => {}))
  let failed = false
  try {
    signal.throwIfAborted()
    yield encodePageResponseMetadata(metadata)
    for await (const chunk of stream.flight) {
      for (let offset = 0; offset < chunk.byteLength; offset += frameLimit) {
        yield chunk.subarray(offset, offset + frameLimit)
      }
    }
  } catch (error) {
    failed = true
    throw error
  } finally {
    abort[Symbol.dispose]()
    if (failed) await close().catch(() => {})
    else await close()
  }
}

export async function loadPageControllers(
  ctx: Context,
  options: Omit<LoadModulesOptions, 'suffix'>,
  authorizePage?: PageAuthorization,
) {
  const files = await scanModules({ ...options, suffix: 'rsc' })
  const parse = createFileRouteParser()
  const names = new Set<string>()
  const prepare = files.map(({ stem, relativePath }) => {
    const segments = parse(stem, relativePath).map(segment => {
      if (segment.kind !== 'static')
        throw new TypeError(`Page controller paths must use static segments: ${relativePath}`)
      return segment.value
    })
    const name = pageMethodPrefix + (segments.join('.') || 'index')
    if (names.has(name)) throw new TypeError(`Duplicate page controller method "${name}" in ${relativePath}`)
    names.add(name)
    return prepareRpcMethod(name)
  })
  const modules = await importModules(files, (value, file) => {
    if (typeof value !== 'function' || !pageControllers.has(value as PageController)) {
      throw new TypeError(`Expected definePageController() as the default export of ${file.relativePath}`)
    }
    return value as PageController
  })
  const authorize = authorizePage?.(ctx)
  return modules.map(({ value: create }, index) => {
    const page = create(ctx)
    return prepare[index]({
      mode: RpcMode.ServerStream,
      async *handle(call: RpcCall) {
        const decoded = decodePageCall(call)
        const denial = await authorize?.(decoded)
        decoded.signal.throwIfAborted()
        yield* streamPage(denial ?? (await page(decoded)), decoded)
      },
    })
  })
}

export async function readPageResponse(source: AsyncIterableIterator<Uint8Array>): Promise<PageResponse> {
  let closing: Promise<void> | undefined
  const close = () =>
    (closing ??= Promise.resolve()
      .then(() => source.return?.())
      .then(() => undefined))
  try {
    const first = await source.next()
    if (first.done) throw new RpcError('INTERNAL', 'Page response is missing metadata')
    let metadata: PageResponseMetadata
    try {
      metadata = pageResponseMetadataSchema.parse(decodeJson(first.value))
    } catch (cause) {
      throw new RpcError('INTERNAL', 'Invalid page response metadata', { cause })
    }
    if (metadata.status === 200) return { ...metadata, stream: { flight: source, close } }
    await close()
    return metadata
  } catch (error) {
    await close().catch(() => {})
    throw error
  }
}
