import { mcpPaths, mcpResource } from './paths.js'
import { groupScopes } from '@9z/user-center-shared/scopes'
import { authCenter } from '@9z/auth-center-shared/scene'
import { type VerifyAccess, bearerToken, accessVerifier } from '@9z/auth-center-shared/access'
import { resolveMcpRoute, type ResolveMcpRoute, routeKey } from './routing.js'
export { resolveMcpRoute } from './routing.js'
import { RpcError } from '@ainess/rpc'
import { toNodeHandler } from '@modelcontextprotocol/node'
import {
  Server,
  createMcpHandler,
  buildOAuthProtectedResourceMetadata,
  getOAuthProtectedResourceMetadataUrl,
} from '@modelcontextprotocol/server'
import { z } from 'zod'
import {
  oauthClient,
  type Client,
  type ProviderClient,
  type Authorize,
  type Descriptor,
  descriptor,
  invocation,
  callProvider,
  type OAuthRequest,
} from './protocol.js'

function serverFor(
  micro: ProviderClient,
  resolve: ResolveMcpRoute,
  verify: VerifyAccess,
  token: string,
  resource: string,
) {
  const server = new Server(
    { name: 'site', version: '1.0.0' },
    { capabilities: { tools: {}, resources: {}, prompts: {} } },
  )
  async function list(kind: Descriptor['kind'], signal: AbortSignal) {
    const caller = await verify({ token, resource }, signal)
    if (!caller) throw new Error('Operation unavailable')
    const providers = groupScopes(caller.scopes)
    const groups = await Promise.all(
      [...providers].map(async ([service, scopes]) => {
        const reply = await callProvider(micro, service, { caller: { ...caller, scopes } }, signal).catch(error => {
          // A service can publish delegable HTTP scopes without installing an MCP provider.
          if (error instanceof RpcError && error.code === 'NOT_FOUND') return []
          throw error
        })
        return descriptor
          .array()
          .parse(reply)
          .filter(item => item.kind === kind && scopes.includes(item.scope))
      }),
    )
    const result = groups.flat()
    if (
      new Set(result.map(item => item.name)).size !== result.length ||
      (kind === 'resource' && new Set(result.map(item => item.uri)).size !== result.length)
    )
      throw new Error('Conflicting MCP capabilities')
    return result
  }
  async function invoke(kind: Descriptor['kind'], id: string, input: unknown, signal: AbortSignal) {
    const item = await resolve(kind, id, signal)
    if (!item) throw new Error('Operation unavailable')
    const caller = await verify({ token, resource, scope: item.scope }, signal)
    if (!caller?.scopes.includes(item.scope)) throw new Error('Operation unavailable')
    const result = await callProvider(
      micro,
      routeKey(kind, id),
      {
        caller: { ...caller, scopes: [item.scope] },
        kind,
        name: item.name,
        ...(kind === 'resource' && { uri: id }),
        input: invocation.shape.input.parse(input ?? {}),
      },
      signal,
    )
    return typeof result === 'string' ? result : JSON.stringify(result)
  }
  server.setRequestHandler('tools/list', async (_request, ctx) => ({
    tools: (await list('tool', ctx.mcpReq.signal)).map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema: { ...inputSchema, type: 'object' as const },
    })),
  }))
  server.setRequestHandler('tools/call', async ({ params }, ctx) => {
    try {
      const text = await invoke('tool', params.name, params.arguments, ctx.mcpReq.signal)
      return { content: [{ type: 'text' as const, text }] }
    } catch {
      ctx.mcpReq.signal.throwIfAborted()
      return { isError: true, content: [{ type: 'text' as const, text: '操作未完成，请核对权限和参数。' }] }
    }
  })
  server.setRequestHandler('resources/list', async (_request, ctx) => ({
    resources: (await list('resource', ctx.mcpReq.signal)).map(({ uri, name, description }) => ({
      uri: uri ?? '',
      name,
      description,
    })),
  }))
  server.setRequestHandler('resources/templates/list', async () => ({ resourceTemplates: [] }))
  server.setRequestHandler('resources/read', async ({ params: { uri } }, ctx) => ({
    contents: [{ uri, text: await invoke('resource', uri, {}, ctx.mcpReq.signal) }],
  }))
  server.setRequestHandler('prompts/list', async (_request, ctx) => ({
    prompts: (await list('prompt', ctx.mcpReq.signal)).map(({ name, description, inputSchema }) => ({
      name,
      description,
      arguments: Object.keys(inputSchema.properties ?? {}).map(name => ({
        name,
        required: Array.isArray(inputSchema.required) && inputSchema.required.includes(name),
      })),
    })),
  }))
  server.setRequestHandler('prompts/get', async ({ params }, ctx) => ({
    messages: [
      {
        role: 'user' as const,
        content: {
          type: 'text' as const,
          text: await invoke('prompt', params.name, params.arguments, ctx.mcpReq.signal),
        },
      },
    ],
  }))
  return server
}

const { root, register, authorize, token, revoke, protectedResource, issuerMetadata } = mcpPaths
const paths = new Set<string>([
  root,
  register,
  authorize,
  token,
  revoke,
  protectedResource,
  protectedResource + root,
  issuerMetadata,
])
const noStore = { 'cache-control': 'no-store', pragma: 'no-cache', 'referrer-policy': 'no-referrer' }
function failure(status: number, error = 'invalid_request') {
  return Response.json({ error }, { status, headers: noStore })
}
function unique(input: URLSearchParams) {
  const values = Object.fromEntries(input)
  if (Object.keys(values).length !== input.size) throw new TypeError('Duplicate parameter')
  return values
}
async function body(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) throw new TypeError('Missing request body')
  const bytes = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 65536) {
      await reader.cancel()
      throw new RangeError('Request too large')
    }
    bytes.push(value)
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(bytes))
}
async function oauth(request: Request, url: URL): Promise<OAuthRequest> {
  const path = url.pathname
  if (path === authorize && request.method === 'GET') return { action: 'authorize', params: unique(url.searchParams) }
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (path === register && type === 'application/json') {
    const params = z.record(z.string(), z.json()).parse(JSON.parse(await body(request)))
    return { action: 'register', params }
  }
  if (type !== 'application/x-www-form-urlencoded' || path === register) throw new TypeError('Invalid form')
  const form = new URLSearchParams(await body(request))
  if (path === authorize) {
    const selected = form.getAll('scope')
    form.delete('scope')
    return { action: 'decide', params: unique(form), selected, cookie: request.headers.get('cookie') ?? '' }
  }
  return { action: path === token ? 'token' : 'revoke', params: unique(form) }
}

export function createMicroEndpoint(
  origin: string,
  micro: ProviderClient & Client,
  discovery: Parameters<typeof resolveMcpRoute>[0],
) {
  return createEndpoint(
    origin,
    micro,
    oauthClient(micro, authCenter),
    accessVerifier(micro),
    resolveMcpRoute(discovery),
  )
}

export function createEndpoint(
  origin: string,
  micro: ProviderClient,
  send: Authorize,
  verify: VerifyAccess,
  resolve: ResolveMcpRoute,
) {
  const resource = new URL(mcpResource(origin))
  const metadataUrl = getOAuthProtectedResourceMetadataUrl(resource)
  const issuer = {
    issuer: origin,
    authorization_endpoint: origin + authorize,
    registration_endpoint: origin + register,
    token_endpoint: origin + token,
    revocation_endpoint: origin + revoke,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    authorization_response_iss_parameter_supported: true,
  }
  const metadata = buildOAuthProtectedResourceMetadata({
    oauthMetadata: issuer,
    resourceServerUrl: resource,
    resourceName: 'Site MCP',
  })
  const handler = createMcpHandler(
    ({ authInfo }) => {
      if (!authInfo) throw new Error('Access required')
      return serverFor(micro, resolve, verify, authInfo.token, resource.href)
    },
    {
      legacy: 'stateless',
    },
  )
  async function fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname
    if (!paths.has(path)) return failure(404)
    const from = request.headers.get('origin')
    if ((request.headers.get('host') ?? url.host) !== resource.host || (from !== null && from !== origin))
      return failure(403)
    if (path === issuerMetadata || path.startsWith(protectedResource)) {
      if (request.method !== 'GET') return failure(405)
      return Response.json(path === issuerMetadata ? issuer : metadata)
    }
    try {
      if (path === root) {
        const value = request.headers.get('authorization')
        const bearer = value && bearerToken([value])
        const user = bearer && (await verify({ token: bearer, resource: resource.href, scope: null }, request.signal))
        if (!user || !bearer)
          return Response.json(
            { error: 'invalid_token' },
            { status: 401, headers: { ...noStore, 'WWW-Authenticate': `Bearer resource_metadata="${metadataUrl}"` } },
          )
        return await handler.fetch(request, {
          authInfo: { token: bearer, clientId: user.clientId, scopes: user.scopes, resource },
        })
      }
      if (request.method !== 'POST' && !(path === authorize && request.method === 'GET')) return failure(405)
      if (path === authorize && request.method === 'POST' && from !== origin) return failure(403)
      let command: OAuthRequest
      try {
        command = await oauth(request, url)
      } catch (error) {
        return failure(error instanceof RangeError ? 413 : 400)
      }
      const result = await send(command, request.signal)
      const headers = new Headers(noStore)
      if (result.cookie) headers.set('set-cookie', result.cookie)
      if (result.location) headers.set('location', result.location)
      if (command.action === 'decide' && result.status >= 400) {
        return new Response(
          result.status === 409
            ? '权限或授权记录已变化。请返回并刷新授权页，再次确认。'
            : '请求已失效，请从客户端重新发起授权。',
          { status: result.status, headers: { ...noStore, 'content-type': 'text/plain;charset=utf-8' } },
        )
      }
      return result.body
        ? Response.json(result.body, { status: result.status, headers })
        : new Response(null, { status: result.status, headers })
    } catch {
      request.signal.throwIfAborted()
      return failure(503, 'temporarily_unavailable')
    }
  }
  const node = toNodeHandler({ fetch })
  return { fetch, node, matches: (path: string) => paths.has(path), close: () => handler.close() }
}
