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
import { decodeJson, encodeJson, encodeViewRequest, type HomRequest, namespaceSchema, rpcFrames } from './protocol.js'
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
type Micro = Pick<MicroClient, 'request'>
type StreamingMicro = Pick<MicroClient, 'request' | 'stream'>
type RequestOptions = Parameters<MicroClient['request']>[3]
type PageRoute = ScopedPagePath | { namespace: string; operation: string }
const publicHandlers = new WeakSet<UnaryMethod['handle'] | StreamMethod['handle'] | InputMethod['handle']>()
const methodName = z.string().min(1)
const publicMethodList = z.array(
  z.union([
    methodName,
    z.strictObject({ name: methodName, mode: z.literal([RpcMode.ServerStream, RpcMode.ClientStream]) }),
  ]),
)
type PublishedMethod = z.output<typeof publicMethodList>[number]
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
export function definePublicHOMController(create: PublicController) {
  return (ctx: Context) => {
    const controller = create(ctx)
    const handle: UnaryMethod['handle'] = call => controller.handle({ ...call, data: decodeGatewayCall(call, 'hom') })
    if (controller.mode === RpcMode.ServerStream) {
      const stream: StreamMethod['handle'] = async call => rpcFrames(await handle(call), rpcPayloadLimit(), call.signal)
      publicHandlers.add(stream)
      return { mode: RpcMode.ServerStream as const, handle: stream }
    }
    publicHandlers.add(handle)
    if (controller.mode === RpcMode.ClientStream) return { mode: RpcMode.ClientStream as const, handle }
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
        if (!internal && method.mode !== RpcMode.Bidi && publicHandlers.has(method.handle)) {
          published.push(method.mode === RpcMode.Unary ? method.name : { name: method.name, mode: method.mode })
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
  const method = published.find(item => publishedName(item) === operation)
  if (!method) return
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
          : await buffer(micro.stream(namespace, operation, payload, options))
    try {
      return decode(response)
    } catch (cause) {
      throw new RpcError('INTERNAL', 'Invalid target response', { cause })
    }
  }
  return Object.assign(forward, { acceptsUpload })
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
