import { addAbortListener } from 'node:events'
import { buffer } from 'node:stream/consumers'
import {
  matchesPageProviderPath,
  type ScopedPagePath,
  splitScopedPagePath as splitPagePath,
} from '@9z/page-routing-shared'
import type { MicroClient } from '@ainess/micro'
import { loadMicroControllers, type MicroControllerDirectoryOptions } from '@ainess/micro/controllers'
import { type RpcCallOptions, type RpcMethod, RpcError, RpcMode, rpcPayloadLimit } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import {
  loadPageControllers,
  type PageAuthorization,
  type PageCall,
  type PageController,
  type PageControllerResponse,
  type PageErrorRenderer,
  pageMethodPrefix,
  PagePayloadLimitError,
  readPageResponse,
  scopedPageMethod,
} from './page.js'
import {
  decodeHomResponse,
  decodeJson,
  downloadFrames,
  downloadMetadata,
  encodeHomResponse,
  encodeJson,
  encodeViewRequest,
  type HomDownload,
  type HomRequest,
  type JsonValue,
  namespaceSchema,
  rpcFrames,
} from './protocol.js'
import { decodeGatewayCall, guardInternal } from './rpc.js'

type UnaryMethod = Extract<RpcMethod, { mode: RpcMode.Unary }>
type UnaryController = (ctx: Context) => Omit<UnaryMethod, 'name'>
type HomCall = Omit<Parameters<UnaryMethod['handle']>[0], 'data'> & {
  data: HomRequest
  input?: AsyncIterable<Uint8Array>
}
type InputMethod = Extract<RpcMethod, { mode: RpcMode.ClientStream }>
type InputController = (ctx: Context) => Omit<InputMethod, 'name'>
type StreamMethod = Extract<RpcMethod, { mode: RpcMode.ServerStream }>
type StreamController = (ctx: Context) => Omit<StreamMethod, 'name'>
type PublicController<Mode extends RpcMode = RpcMode.Unary | RpcMode.ServerStream | RpcMode.ClientStream> = (
  ctx: Context,
) => {
  mode: Mode
  handle(call: HomCall): ReturnType<UnaryMethod['handle']>
}
type BidiMethod = Extract<RpcMethod, { mode: RpcMode.Bidi }>
type ExtendedController = (ctx: Context) =>
  | {
      mode: RpcMode.Bidi
      maxJsonBytes: number
      handle(call: HomCall): ReturnType<UnaryMethod['handle']>
    }
  | {
      mode: RpcMode.ServerStream
      binary: true
      pathParam?: true
      handle(call: HomCall): Promise<HomDownload | Uint8Array>
    }
type Micro = Pick<MicroClient, 'request'>
type StreamingMicro = Pick<MicroClient, 'request' | 'stream'>
type RequestOptions = Parameters<MicroClient['request']>[3]
type PageRoute = ScopedPagePath | { namespace: string; operation: string }
const methodName = z.string().min(1)
const publicMethodList = z.array(
  z.union([
    methodName,
    z.strictObject({ name: methodName, mode: z.literal(RpcMode.Bidi), maxJsonBytes: z.int().positive() }),
    z.strictObject({
      name: methodName,
      mode: z.literal(RpcMode.ServerStream),
      binary: z.literal(true),
      pathParam: z.literal(true).optional(),
    }),
    z.strictObject({ name: methodName, mode: z.literal([RpcMode.ServerStream, RpcMode.ClientStream]) }),
  ]),
)
type PublishedMethod = z.output<typeof publicMethodList>[number]
const publicHandlers = new WeakMap<RpcMethod['handle'], (name: string) => PublishedMethod>()
function publishedName(method: PublishedMethod) {
  return typeof method === 'string' ? method : method.name
}
const invalidRpcSegment = /[\\:*?#{}()[\].]/u

export const publicHOMMethodsOperation = 'hom.list'

export function publicHOMMethodName(path: string, prefix = ''): string | undefined {
  const segments = path.split('/')
  if (Buffer.byteLength(prefix + path) > 255 || segments.some(part => !part || invalidRpcSegment.test(part))) {
    return
  }
  return prefix + segments.join('.')
}

export function definePublicHOMController(create: PublicController<RpcMode.Unary>): UnaryController
export function definePublicHOMController(
  create: PublicController,
): (ctx: Context) => ReturnType<UnaryController | StreamController | InputController>
export function definePublicHOMController(
  create: ExtendedController,
): (ctx: Context) => Omit<BidiMethod, 'name'> | Omit<StreamMethod, 'name'>
export function definePublicHOMController(
  create: PublicController | ExtendedController,
): (ctx: Context) => ReturnType<UnaryController | StreamController | InputController> | Omit<BidiMethod, 'name'> {
  return (ctx: Context) => {
    const controller = create(ctx)
    if (controller.mode === RpcMode.Bidi) {
      const handle: BidiMethod['handle'] = async call => {
        const metadata = decodeGatewayCall(call, 'hom')
        if (metadata.upload || metadata.body !== undefined)
          throw new RpcError('INVALID_ARGUMENT', 'Expected streamed JSON input')
        const chunks: Uint8Array[] = []
        let length = 0
        for await (const frame of call.input) {
          call.signal.throwIfAborted()
          length += frame.byteLength
          if (length > controller.maxJsonBytes) throw new RpcError('RESOURCE_EXHAUSTED', 'JSON body exceeds limit')
          chunks.push(frame)
        }
        call.signal.throwIfAborted()
        let body: JsonValue
        try {
          body = decodeJson(Buffer.concat(chunks, length)) as JsonValue
        } catch {
          return rpcFrames(
            encodeHomResponse({ status: 400, body: { error: 'Invalid JSON request body' } }),
            rpcPayloadLimit(),
            call.signal,
          )
        }
        const result = await controller.handle({ ...call, data: { ...metadata, body } })
        return rpcFrames(result, rpcPayloadLimit(), call.signal)
      }
      publicHandlers.set(handle, name => ({ name, mode: RpcMode.Bidi, maxJsonBytes: controller.maxJsonBytes }))
      return { mode: RpcMode.Bidi as const, handle }
    }
    if ('binary' in controller) {
      const handle: StreamMethod['handle'] = async call =>
        downloadFrames(
          await controller.handle({ ...call, data: decodeGatewayCall(call, 'hom') }),
          rpcPayloadLimit(),
          call.signal,
        )
      publicHandlers.set(handle, name => ({
        name,
        mode: RpcMode.ServerStream,
        binary: true,
        pathParam: controller.pathParam,
      }))
      return { mode: RpcMode.ServerStream as const, handle }
    }
    const handle: UnaryMethod['handle'] = call => controller.handle({ ...call, data: decodeGatewayCall(call, 'hom') })
    if (controller.mode === RpcMode.ServerStream) {
      const stream: StreamMethod['handle'] = async call => rpcFrames(await handle(call), rpcPayloadLimit(), call.signal)
      publicHandlers.set(stream, name => ({ name, mode: RpcMode.ServerStream }))
      return { mode: RpcMode.ServerStream as const, handle: stream }
    }
    if (controller.mode === RpcMode.ClientStream) {
      publicHandlers.set(handle, name => ({ name, mode: RpcMode.ClientStream }))
      return { mode: RpcMode.ClientStream as const, handle }
    }
    publicHandlers.set(handle, name => name)
    return { mode: RpcMode.Unary as const, handle }
  }
}

const internalMethods = new WeakMap<object, readonly RpcMethod[]>()

export function provideInternalMethods<T extends object>(service: T, methods: readonly RpcMethod[]): T {
  internalMethods.set(service, methods)
  return service
}

export function publicHOMControllers({
  inject,
  authorizePage,
  renderPageError,
  scopePage,
  ...options
}: MicroControllerDirectoryOptions & {
  authorizePage?: PageAuthorization
  renderPageError?: PageErrorRenderer
  scopePage?: PageController
}) {
  return {
    name: 'public-hom-controllers',
    inject,
    async apply(ctx: Context) {
      const methods = await loadMicroControllers(ctx, options)
      const published: PublishedMethod[] = []
      const guarded: RpcMethod[] = []
      const names = new Set([publicHOMMethodsOperation])
      function add(method: RpcMethod, internal: boolean) {
        if (method.name.startsWith(pageMethodPrefix) || names.has(method.name))
          throw new TypeError(`Duplicate or reserved RPC method "${method.name}"`)
        names.add(method.name)
        const describe = publicHandlers.get(method.handle)
        if (!internal && describe) {
          published.push(describe(method.name))
          guarded.push(method)
        } else {
          // A second Micro call may reach a different instance while a service is being replaced.
          guarded.push(guardInternal(method))
        }
      }
      for (const method of methods) add(method, false)
      for (const key of Object.keys(ctx.fiber.inject)) {
        for (const method of internalMethods.get(ctx.get(key)) ?? []) add(method, true)
      }
      const pages = await loadPageControllers(ctx, options, authorizePage, renderPageError, scopePage)
      published.push(...pages.map(page => page.name))
      const catalogue = encodeJson(published.sort((a, b) => (publishedName(a) < publishedName(b) ? -1 : 1)))
      ctx.provide('microControllers', [
        ...guarded,
        ...pages,
        {
          name: publicHOMMethodsOperation,
          mode: RpcMode.Unary,
          handle({ data }) {
            if (data.byteLength !== 0) throw new RpcError('INVALID_ARGUMENT', 'Public HOM catalogue takes no input')
            return catalogue
          },
        },
      ] satisfies readonly RpcMethod[])
    },
  }
}

async function publicMethods(micro: Micro, namespace: string, options?: RequestOptions) {
  const reply = await micro.request(namespace, publicHOMMethodsOperation, undefined, options)
  try {
    return publicMethodList.parse(decodeJson(reply))
  } catch (cause) {
    throw new RpcError('INTERNAL', 'Invalid public HOM catalogue', { cause })
  }
}

export async function listPublicHOMMethods(micro: Micro, namespace: string, options?: RequestOptions) {
  return (await publicMethods(micro, namespace, options)).map(publishedName)
}

export async function findPublicHOMRpc(
  micro: StreamingMicro,
  { namespace, operation }: { namespace: string; operation: string },
  options?: RequestOptions,
) {
  if (operation.startsWith(pageMethodPrefix)) return
  const published = await publicMethods(micro, namespace, options)
  const exact = published.find(item => publishedName(item) === operation)
  const last = operation.lastIndexOf('.')
  const method =
    exact ??
    (last > 0 && last < operation.length - 1
      ? published.find(
          item =>
            typeof item !== 'string' && 'pathParam' in item && item.pathParam && item.name === operation.slice(0, last),
        )
      : undefined)
  if (!method || (exact && typeof exact !== 'string' && 'pathParam' in exact && exact.pathParam)) return
  operation = publishedName(method)
  const maxJsonBytes = typeof method !== 'string' && method.mode === RpcMode.Bidi ? method.maxJsonBytes : undefined
  const download =
    typeof method !== 'string' && 'binary' in method
      ? async (payload: Uint8Array) =>
          readDownload(
            micro.stream(namespace, operation, payload, {
              ...options,
              timeoutMs: false,
              firstResponseTimeoutMs: 30000,
              readIdleTimeoutMs: 30000,
            }),
          )
      : undefined
  const acceptsUpload = typeof method !== 'string' && method.mode === RpcMode.ClientStream
  async function forward<Result>(
    payload: Uint8Array,
    decode: (data: Uint8Array) => Result,
    input?: RpcCallOptions['input'],
  ): Promise<Result> {
    const response =
      typeof method === 'string'
        ? await micro.request(namespace, operation, payload, options)
        : acceptsUpload
          ? await micro.request(namespace, operation, payload, { ...options, input: input ?? async function* () {} })
          : await buffer(micro.stream(namespace, operation, payload, maxJsonBytes ? { ...options, input } : options))
    try {
      return decode(response)
    } catch (cause) {
      throw new RpcError('INTERNAL', 'Invalid target response', { cause })
    }
  }
  return Object.assign(forward, { acceptsUpload, maxJsonBytes, operation, download })
}

export function splitScopedPagePath(value: string): ScopedPagePath | undefined {
  const scope = splitPagePath(value)
  if (scope && namespaceSchema.safeParse(scope.namespace).success) return scope
}

export async function openPublicPage(
  micro: StreamingMicro,
  route: PageRoute,
  payload: Uint8Array,
  signal?: AbortSignal,
) {
  const { namespace } = route
  const path = 'path' in route ? route.path : undefined
  const operation = 'operation' in route ? route.operation : publicHOMMethodName(route.path, pageMethodPrefix)
  const published = await listPublicHOMMethods(micro, namespace, { signal })
  const exact =
    operation?.startsWith(pageMethodPrefix) && operation !== scopedPageMethod && published.includes(operation)
      ? operation
      : undefined
  const scope = !exact && path !== undefined && published.includes(scopedPageMethod) && splitScopedPagePath(path)
  const method = exact ?? (scope ? scopedPageMethod : undefined)
  if (!method) throw new RpcError('NOT_FOUND', 'No matching service page')
  if (payload.byteLength > rpcPayloadLimit(method)) throw new PagePayloadLimitError()

  const response = await readPageResponse(
    micro.stream(namespace, method, payload, {
      signal,
      timeoutMs: false,
      firstResponseTimeoutMs: 5_000,
      readIdleTimeoutMs: 30_000,
    }),
  )
  if (
    'stream' in response &&
    response.providers &&
    (!scope || path === undefined || !matchesPageProviderPath(path, response.providers))
  ) {
    await response.stream.close().catch(() => {})
    throw new RpcError('INTERNAL', 'Invalid scoped page provider chain')
  }
  return response
}

export async function forwardScopedPage(
  micro: StreamingMicro,
  { data, signal }: PageCall,
  next: ScopedPagePath,
): Promise<PageControllerResponse> {
  const scope = splitScopedPagePath(data.path)
  if (!scope || scope.namespace !== next.namespace || scope.path !== next.path) {
    throw new TypeError('Expected the next namespace and remaining page path')
  }
  const response = await openPublicPage(micro, next, encodeViewRequest({ ...data, ...next }), signal).catch(
    (error: unknown) => {
      if (error instanceof PagePayloadLimitError) return { status: 413 } as const
      throw error
    },
  )
  if (!('stream' in response)) return response
  const { stream, providers, ...metadata } = response
  const nextProviders: [string, ...string[]] = [next.namespace, ...(providers ?? [])]
  if (signal.aborted) {
    await stream.close().catch(() => {})
    signal.throwIfAborted()
  }
  if (data.method === 'HEAD') {
    await stream.close()
    return { ...metadata, providers: nextProviders, openStream: () => stream }
  }

  // Keep cancellation active while the caller prepares its own response metadata.
  const abort = addAbortListener(signal, () => void stream.close().catch(() => {}))
  return {
    ...metadata,
    providers: nextProviders,
    openStream() {
      abort[Symbol.dispose]()
      return stream
    },
  }
}

async function readDownload(source: AsyncIterableIterator<Uint8Array>) {
  try {
    const first = await source.next()
    if (first.done) throw new RpcError('INTERNAL', 'Missing download metadata')
    const parsed = downloadMetadata.safeParse(decodeJson(first.value))
    if (!parsed.success) {
      const error = decodeHomResponse(first.value)
      if (error.status < 400) throw new RpcError('INTERNAL', 'Invalid download metadata')
      await source.return?.()
      return { error }
    }
    const metadata = parsed.data
    let remaining = metadata.length
    // The source is open after reading metadata, even if HTTP never requests a body frame.
    const frames: AsyncIterableIterator<Uint8Array> = {
      [Symbol.asyncIterator]() {
        return this
      },
      async next() {
        const frame = await source.next()
        if (frame.done) {
          if (remaining) throw new RpcError('INTERNAL', 'Incomplete attachment')
        } else {
          remaining -= frame.value.byteLength
          if (remaining < 0) {
            await source.return?.()
            throw new RpcError('INTERNAL', 'Oversized attachment')
          }
        }
        return frame
      },
      return: source.return?.bind(source),
    }
    return { metadata, frames }
  } catch (error) {
    await source.return?.().catch(() => {})
    if (error instanceof RpcError) throw error
    throw new RpcError('INTERNAL', 'Invalid download metadata', { cause: error })
  }
}
