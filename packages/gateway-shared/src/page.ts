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
  namespaceSchema,
  type ViewRequest,
  viewRedirectSchema,
  viewTargetSchema,
} from './protocol.js'

const pageStreamSchema = z.strictObject({
  status: z.union([z.literal(200), z.number().int().min(400).max(599)]),
  title: z.string().optional(),
  target: viewTargetSchema,
  providers: z.tuple([namespaceSchema], namespaceSchema).optional(),
})
const deniedPageSchema = z.union([z.strictObject({ status: z.literal([400, 403, 404, 413]) }), viewRedirectSchema])
const pageResponseMetadataSchema = z.union([pageStreamSchema, deniedPageSchema])
type PageResponseMetadata = z.infer<typeof pageResponseMetadataSchema>

export const pageMethodPrefix = 'view.'
export const scopedPageMethod = 'view.$scope'
export type DeniedPageResponse = z.infer<typeof deniedPageSchema>
type Awaitable<Value> = Value | Promise<Value>
type PageStream = z.infer<typeof pageStreamSchema>
export type PageResponse = (PageStream & { stream: RscRenderStream }) | DeniedPageResponse
export type PageControllerResponse = (PageStream & { openStream(): Awaitable<RscRenderStream> }) | DeniedPageResponse
export type PageCall = { data: ViewRequest; signal: AbortSignal }
export type PageController = (ctx: Context) => (call: PageCall) => Awaitable<PageControllerResponse>
export type PageAuthorization = (ctx: Context) => (call: PageCall) => Awaitable<DeniedPageResponse | undefined>
export type PageFailure = { status: number; cause?: unknown }
export type PageErrorRenderer = (
  ctx: Context,
) => (failure: PageFailure, call: PageCall) => Awaitable<PageControllerResponse>

export class PagePayloadLimitError extends Error {
  constructor() {
    super('View payload is too large')
    this.name = 'PagePayloadLimitError'
  }
}

const pageControllers = new WeakSet<PageController>()

export function definePageController(create: PageController): PageController {
  pageControllers.add(create)
  return create
}

export function encodePageResponseMetadata(metadata: PageResponseMetadata): Uint8Array<ArrayBuffer> {
  return encodeJson(pageResponseMetadataSchema.parse(metadata))
}

export function rpcFailureStatus(error: unknown): number | undefined {
  if (error instanceof PagePayloadLimitError) return 413
  if (!(error instanceof RpcError)) return
  if (error.code === 'NOT_FOUND') return 404
  if (error.code === 'UNAVAILABLE') return 503
  if (error.code === 'DEADLINE_EXCEEDED') return 504
  return 502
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

type PreparedPage = { metadata: Uint8Array; stream?: RscRenderStream }

async function prepareResponse(response: PageControllerResponse, { data, signal }: PageCall): Promise<PreparedPage> {
  signal.throwIfAborted()
  if (!('openStream' in response)) return { metadata: encodePageResponseMetadata(response) }

  const { openStream, ...view } = response
  const metadata = encodePageResponseMetadata(view)
  if (data.method === 'HEAD') return { metadata }
  return { metadata, stream: await openStream.call(response) }
}

async function preparePage(
  call: PageCall,
  resolve: () => Awaitable<PageControllerResponse>,
  renderError?: ReturnType<PageErrorRenderer>,
): Promise<PreparedPage> {
  let failure: PageFailure
  try {
    const response = await resolve()
    if (!renderError || 'openStream' in response || response.status < 400) {
      return await prepareResponse(response, call)
    }
    failure = { status: response.status }
  } catch (cause) {
    if (!renderError || call.signal.aborted) throw cause
    failure = { status: rpcFailureStatus(cause) ?? 500, cause }
  }

  call.signal.throwIfAborted()
  return prepareResponse(await renderError(failure, call), call)
}

async function* streamPage({ metadata, stream }: PreparedPage, signal: AbortSignal) {
  if (!stream) {
    signal.throwIfAborted()
    yield metadata
    return
  }

  let closing: Promise<void> | undefined
  const close = () => (closing ??= Promise.resolve().then(() => stream.close()))
  const abort = addAbortListener(signal, () => void close().catch(() => {}))
  let failed = false
  try {
    signal.throwIfAborted()
    yield metadata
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
  renderPageError?: PageErrorRenderer,
  scopePage?: PageController,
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
    if (name === scopedPageMethod) throw new TypeError(`Page method "${name}" is reserved for scoped pages`)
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
  if (scopePage && !pageControllers.has(scopePage)) {
    throw new TypeError('Expected definePageController() for scopePage')
  }
  const authorize = authorizePage?.(ctx)
  const renderError = renderPageError?.(ctx)
  const makeMethod = (create: PageController, prepareMethod: ReturnType<typeof prepareRpcMethod>) => {
    const page = create(ctx)
    return prepareMethod({
      mode: RpcMode.ServerStream,
      async *handle(call: RpcCall) {
        const decoded = decodePageCall(call)
        const prepared = await preparePage(
          decoded,
          async () => {
            const denial = await authorize?.(decoded)
            decoded.signal.throwIfAborted()
            return denial ?? page(decoded)
          },
          renderError,
        )
        yield* streamPage(prepared, decoded.signal)
      },
    })
  }
  const methods = modules.map(({ value }, index) => makeMethod(value, prepare[index]))
  if (scopePage) methods.push(makeMethod(scopePage, prepareRpcMethod(scopedPageMethod)))
  return methods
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
    if ('target' in metadata) return { ...metadata, stream: { flight: source, close } }
    await close()
    return metadata
  } catch (error) {
    await close().catch(() => {})
    throw error
  }
}
