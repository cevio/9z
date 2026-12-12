import { addAbortListener } from 'node:events'
import {
  matchesPageProviderPath,
  type ScopedPagePath,
  splitScopedPagePath as splitPagePath,
} from '@9z/page-routing-shared'
import type { MicroClient } from '@ainess/micro'
import { loadMicroControllers, type MicroControllerDirectoryOptions } from '@ainess/micro/controllers'
import { type RpcMethod, RpcError, RpcMode, rpcPayloadLimit } from '@ainess/rpc'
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
  decodeGatewayRequest,
  decodeJson,
  encodeJson,
  encodeViewRequest,
  type GatewayRequest,
  gatewayRequestSchema,
  type HomRequest,
  namespaceSchema,
} from './protocol.js'

type UnaryMethod = Extract<RpcMethod, { mode: RpcMode.Unary }>
type UnaryController = (ctx: Context) => Omit<UnaryMethod, 'name'>
type HomCall = Omit<Parameters<UnaryMethod['handle']>[0], 'data'> & { data: HomRequest }
type PublicController = (ctx: Context) => {
  mode: RpcMode.Unary
  handle(call: HomCall): ReturnType<UnaryMethod['handle']>
}
type Micro = Pick<MicroClient, 'request'>
type PageMicro = Pick<MicroClient, 'request' | 'stream'>
type RequestOptions = Parameters<MicroClient['request']>[3]
type PageRoute = ScopedPagePath | { namespace: string; operation: string }
const publicHandlers = new WeakSet<UnaryMethod['handle']>()
const publicMethodList = z.array(z.string().min(1))
const invalidRpcSegment = /[\\:*?#{}()[\].]/u

export const publicHOMMethodsOperation = 'hom.list'

export function publicHOMMethodName(path: string, prefix = ''): string | undefined {
  const segments = path.split('/')
  if (Buffer.byteLength(prefix + path) > 255 || segments.some(part => !part || invalidRpcSegment.test(part))) {
    return
  }
  return prefix + segments.join('.')
}

export function definePublicHOMController(create: PublicController): UnaryController {
  return ctx => {
    const controller = create(ctx)
    const handle: UnaryMethod['handle'] = call => {
      call.signal.throwIfAborted()
      let data: GatewayRequest
      try {
        data = decodeGatewayRequest(call.data)
      } catch (cause) {
        throw new RpcError('INVALID_ARGUMENT', 'Invalid Gateway request', { cause })
      }
      if (data.kind !== 'hom') throw new RpcError('NOT_FOUND', 'Unsupported Gateway request kind')
      return controller.handle({ ...call, data })
    }
    publicHandlers.add(handle)
    return { mode: controller.mode, handle }
  }
}

function isGatewayRequest(data: Uint8Array) {
  if (!data.byteLength) return false
  try {
    const input = decodeJson(data)
    if (!input || typeof input !== 'object' || !('kind' in input)) return false
    return gatewayRequestSchema.safeParse(input).success
  } catch {
    // Internal RPC owns payloads that the Gateway codec cannot decode or validate.
    return false
  }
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
      const published: string[] = []
      const guarded = methods.map(method => {
        if (method.name.startsWith(pageMethodPrefix)) {
          throw new TypeError(`RPC method "${method.name}" uses the reserved page prefix "${pageMethodPrefix}"`)
        }
        if (method.mode !== RpcMode.Unary) return method
        if (publicHandlers.has(method.handle)) {
          published.push(method.name)
          return method
        }
        const handle: UnaryMethod['handle'] = call => {
          // A second Micro call may reach another instance while a service is being replaced.
          if (isGatewayRequest(call.data)) throw new RpcError('NOT_FOUND', 'RPC method is internal')
          return method.handle(call)
        }
        return { ...method, handle }
      })
      const pages = await loadPageControllers(ctx, options, authorizePage, renderPageError, scopePage)
      published.push(...pages.map(page => page.name))
      const catalogue = encodeJson(published.sort())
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

export async function listPublicHOMMethods(
  micro: Micro,
  namespace: string,
  options?: RequestOptions,
): Promise<string[]> {
  const reply = await micro.request(namespace, publicHOMMethodsOperation, undefined, options)
  try {
    return publicMethodList.parse(decodeJson(reply))
  } catch (cause) {
    throw new RpcError('INTERNAL', 'Invalid public HOM catalogue', { cause })
  }
}

export async function findPublicHOMRpc(
  micro: Micro,
  { namespace, operation }: { namespace: string; operation: string },
  options?: RequestOptions,
) {
  if (operation.startsWith(pageMethodPrefix)) return
  const published = await listPublicHOMMethods(micro, namespace, options)
  if (!published.includes(operation)) return
  return async <Result>(payload: Uint8Array, decode: (data: Uint8Array) => Result): Promise<Result> => {
    const response = await micro.request(namespace, operation, payload, options)
    try {
      return decode(response)
    } catch (cause) {
      throw new RpcError('INTERNAL', 'Invalid target response', { cause })
    }
  }
}

export function splitScopedPagePath(value: string): ScopedPagePath | undefined {
  const scope = splitPagePath(value)
  if (scope && namespaceSchema.safeParse(scope.namespace).success) return scope
}

export async function openPublicPage(micro: PageMicro, route: PageRoute, payload: Uint8Array, signal?: AbortSignal) {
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
  micro: PageMicro,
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
