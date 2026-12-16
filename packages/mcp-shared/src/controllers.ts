import { scopeNamespace } from '@9z/user-center-shared/scopes'
import type { AccessIdentity } from '@9z/auth-center-shared/access'
import { routeKey, routeMethod } from './routing.js'
import { decodeJson, encodeJson, provideInternalMethods } from '@9z/gateway-shared'
import { scanModules, importModules } from '@ainess/loader'
import { RpcMode, RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import {
  receive,
  chunks,
  type Authorize,
  oauthMethod,
  oauthRequest,
  providerMethod,
  descriptor,
  type Descriptor,
  type invocation,
  providerRequest,
} from './protocol.js'

const marker = Symbol('MCP')
type Call = { ctx: Context; caller: AccessIdentity; signal?: AbortSignal }
type Definition<T extends z.ZodObject> = {
  name: string
  description: string
  scope: string
  input: T
  handle(input: z.output<T>, call: Call): unknown
} & ({ kind: 'tool' | 'prompt'; uri?: never } | { kind: 'resource'; uri: string })

export interface Controller {
  readonly [marker]: true
  info: Descriptor
  execute(input: unknown, call: Call): unknown
}
export function defineMCP<T extends z.ZodObject>(definition: Definition<T>): Controller {
  const { input, handle, ...fields } = definition
  const info = descriptor.parse({ ...fields, inputSchema: z.toJSONSchema(input, { io: 'input' }) })
  if (info.kind === 'resource' && (!info.uri || Object.keys(input.shape).length))
    throw new TypeError('A static resource requires a URI and empty input')
  return { [marker]: true, info, execute: (data, call) => handle(input.parse(data), call) }
}
export async function loadMCP(directory: string | URL, namespace: string, ctx: Context, signal?: AbortSignal) {
  const files = await scanModules({ directory, suffix: 'mcp' })
  const entries = await importModules(
    files,
    (value, file) => {
      if (!value || typeof value !== 'object' || !(marker in value) || value[marker] !== true)
        throw new TypeError(`Expected defineMCP in ${file.relativePath}`)
      return value as Controller
    },
    signal,
  )
  const controllers = new Map<string, Controller>()
  const routes = new Map<string, Pick<Descriptor, 'name' | 'scope'>>()
  for (const { value } of entries) {
    const { name, scope, uri } = value.info
    if (scopeNamespace(scope) !== namespace) throw new Error('MCP scope belongs to a different service')
    const key = routeKey(value.info.kind, uri ?? name)
    if (controllers.has(name) || routes.has(key)) throw new Error(`Duplicate MCP controller ${name}`)
    routes.set(key, { name, scope })
    controllers.set(name, value)
  }
  return {
    services: [namespace, ...routes.keys()],
    route(key: string) {
      const route = routes.get(key)
      if (!route) throw new RpcError('NOT_FOUND', 'MCP operation unavailable')
      return route
    },
    list(caller: AccessIdentity) {
      return [...controllers.values()].map(c => c.info).filter(info => caller.scopes.includes(info.scope))
    },
    async invoke({ name, kind, caller, input, uri }: z.infer<typeof invocation>, signal?: AbortSignal) {
      signal?.throwIfAborted()
      const entry = controllers.get(name)
      if (!entry || entry.info.kind !== kind || entry.info.uri !== uri || !caller.scopes.includes(entry.info.scope))
        throw new RpcError('INVALID_ARGUMENT', 'MCP operation unavailable')
      return entry.execute(input, { ctx, caller, signal })
    },
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly mcpOAuth: Authorize
    readonly mcpControllers: Awaited<ReturnType<typeof loadMCP>>
  }
}
export function mcpControllers(namespace: string, directory: URL, inject: string[]) {
  return {
    name: 'mcp-controllers',
    inject,
    async apply(ctx: Context) {
      const lifetime = new AbortController()
      ctx.effect(() => () => lifetime.abort())
      const entries = await loadMCP(directory, namespace, ctx, lifetime.signal)
      provideInternalMethods(entries, [
        {
          name: routeMethod,
          mode: RpcMode.Unary,
          handle({ data }) {
            return encodeJson(entries.route(z.string().parse(decodeJson(data))))
          },
        },
        {
          name: providerMethod,
          mode: RpcMode.Bidi,
          async handle({ input, signal }) {
            const request = providerRequest.parse(await receive(input))
            const result = 'kind' in request ? await entries.invoke(request, signal) : entries.list(request.caller)
            return chunks(result, signal)
          },
        },
      ])
      ctx.provide('microServices', entries.services)
      ctx.provide('mcpControllers', entries)
    },
  }
}

export function mcpOAuth(create: (ctx: Context) => Authorize, inject: string[]) {
  return {
    name: 'mcp-oauth',
    inject,
    apply(ctx: Context) {
      const authorize = create(ctx)
      provideInternalMethods(authorize, [
        {
          name: oauthMethod,
          mode: RpcMode.Unary,
          async handle({ data, signal }) {
            const command = oauthRequest.parse(decodeJson(data))
            return encodeJson(await authorize(command, signal))
          },
        },
      ])
      ctx.provide('mcpOAuth', authorize)
    },
  }
}
