import { isPromise } from 'node:util/types'
import { createFileRouteParser, importModules, scanModules } from '@ainess/loader'
import type { FileRouteSegment } from '@ainess/loader'
import { RpcError, RpcMode } from '@ainess/rpc'
import type { RpcCall, RpcMethod } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { decodeHomRequest, encodeHomResponse, homMethod, httpMethodSchema } from './protocol.js'
import type { HomRequest, HomResponse } from './protocol.js'

export interface HOMControllerCall extends Omit<RpcCall, 'data'> {
  data: HomRequest & { params: Record<string, string> }
}

export interface HOMControllerDefinition {
  mode: RpcMode.Unary
  method: string
  handle(call: HOMControllerCall): HomResponse | Promise<HomResponse>
}

export type HOMControllerFactory = (ctx: Context) => HOMControllerDefinition

export interface HOMControllerRoute {
  readonly method: string
  readonly segments: readonly FileRouteSegment[]
  readonly handle: HOMControllerDefinition['handle']
}

export interface LoadHOMControllersOptions {
  directory: string | URL
  extensions?: readonly string[]
  signal?: AbortSignal
}

export function defineHOMController(factory: HOMControllerFactory): HOMControllerFactory {
  return factory
}

function readController(factory: unknown, ctx: Context): HOMControllerDefinition {
  if (typeof factory !== 'function') throw new TypeError('Expected a HOM Controller factory')
  const definition = (factory as HOMControllerFactory)(ctx)
  if (isPromise(definition)) {
    void definition.catch(() => {})
    throw new TypeError('HOM Controller factory must return synchronously')
  }
  if (definition?.mode !== RpcMode.Unary || typeof definition.handle !== 'function') {
    throw new TypeError('Expected a unary HOM Controller with a handler')
  }
  if (!httpMethodSchema.safeParse(definition.method).success) {
    throw new TypeError('HOM Controller requires a valid HTTP method')
  }
  return definition
}

export async function loadHOMControllers(
  ctx: Context,
  { directory, extensions = ['.js'], signal }: LoadHOMControllersOptions,
): Promise<readonly HOMControllerRoute[]> {
  signal?.throwIfAborted()
  const files = await scanModules({ directory, extensions, suffix: 'hom' })
  const parse = createFileRouteParser()
  const paths = new Map(files.map(file => [file, parse(file.stem, file.relativePath)]))
  const used = new Map<string, string>()
  const modules = await importModules(
    files,
    (value, file) => {
      const controller = readController(value, ctx)
      // biome-ignore lint/style/noNonNullAssertion: The map was populated from the same list passed to the Loader.
      const segments = paths.get(file)!
      const shape = segments.map(segment =>
        segment.kind === 'static' ? [segment.kind, segment.value] : [segment.kind],
      )
      const key = JSON.stringify([controller.method, shape])
      const previous = used.get(key)
      if (previous !== undefined) throw new TypeError(`Duplicate HOM route for ${previous} and ${file.relativePath}`)
      used.set(key, file.relativePath)
      return { method: controller.method, segments, handle: controller.handle.bind(controller) }
    },
    signal,
    { stopWaitingOnAbort: true },
  )
  return modules.map(({ value }) => value)
}

const ranks = { static: '3', parameter: '2', 'catch-all': '1' }

function splitPath(path: string) {
  return path === ''
    ? []
    : path.split('/').map(raw => {
        try {
          return { raw, decoded: decodeURIComponent(raw) }
        } catch {
          return { raw }
        }
      })
}

function match(
  route: readonly FileRouteSegment[],
  parts: ReturnType<typeof splitPath>,
): Record<string, string> | undefined {
  const params: Record<string, string> = {}
  for (const [index, segment] of route.entries()) {
    if (segment.kind === 'catch-all') {
      const tail = parts
        .slice(index)
        .map(segment => segment.raw)
        .join('/')
      if (tail === '') return undefined
      params[segment.name] = tail
      return params
    }
    const part = parts[index]
    if (!part?.raw) return undefined
    if (segment.kind === 'parameter') params[segment.name] = part.raw
    else if (part.decoded !== segment.value) return undefined
  }
  return parts.length === route.length ? params : undefined
}

function readRequest(bytes: Uint8Array): HomRequest {
  try {
    return decodeHomRequest(bytes)
  } catch (cause) {
    throw new RpcError('INVALID_ARGUMENT', 'Invalid HOM request', { cause })
  }
}

export function createHOMRpcMethod(
  controllers: readonly HOMControllerRoute[],
): Extract<RpcMethod, { mode: RpcMode.Unary }> {
  const order = controllers.map(route => ({ route, rank: route.segments.map(segment => ranks[segment.kind]).join('') }))
  order.sort((left, right) => right.rank.localeCompare(left.rank))
  return {
    name: homMethod,
    mode: RpcMode.Unary,
    async handle({ data, signal, peer }) {
      signal.throwIfAborted()
      const request = readRequest(data)
      const parts = splitPath(request.path)
      const allowed = new Set<string>()
      for (const { route } of order) {
        const params = match(route.segments, parts)
        if (params === undefined) continue
        if (route.method === request.method) {
          return encodeHomResponse(await route.handle({ data: { ...request, params }, signal, peer }))
        }
        allowed.add(route.method)
      }
      return encodeHomResponse(
        allowed.size ? { status: 405, headers: { allow: [[...allowed].sort().join(', ')] } } : { status: 404 },
      )
    },
  }
}
