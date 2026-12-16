import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RpcError } from '@ainess/rpc'
import { createEndpoint } from '@9z/mcp-shared/http'

test('browser and server use the same MCP resource and consent paths', async () => {
  const { mcpPaths, mcpResource } = await import('@9z/mcp-shared/paths')
  assert.equal(mcpPaths.authorize, '/mcp/oauth/authorize')
  assert.equal(mcpResource('https://site.test'), 'https://site.test/mcp')
})
test('MCP requires access before initialization, binds metadata to configuration and rejects cross-origin consent', async t => {
  const origin = 'https://site.test'
  const api = createEndpoint(
    origin,
    {
      stream() {
        throw new Error('unexpected dispatch')
      },
    },
    async () => ({ status: 401 }),
    async () => null,
    async () => null,
  )
  t.after(() => api.close())
  const request = (path: string, init?: RequestInit) => api.fetch(new Request(origin + path, init))
  const response = await request('/mcp', { method: 'POST', headers: { cookie: 'web=session' } })
  assert.equal(response.status, 401)
  assert.ok(response.headers.get('www-authenticate')?.includes(`${origin}/.well-known/oauth-protected-resource/mcp`))
  assert.equal((await request('/mcp', { headers: { authorization: 'Bearer static' } })).status, 401)
  assert.equal(
    (await request('/mcp/oauth/authorize', { method: 'POST', headers: { origin: 'https://other.test' } })).status,
    403,
  )
  assert.equal(
    (await request('/mcp/oauth/token', { method: 'POST', body: new URLSearchParams('code=x&code=y') })).status,
    400,
  )
  const metadata = await (await request('/.well-known/oauth-authorization-server')).json()
  assert.deepEqual(metadata.code_challenge_methods_supported, ['S256'])
  assert.equal(metadata.issuer, origin)
  assert.equal(metadata.registration_endpoint, `${origin}/mcp/oauth/register`)
})

for (const mode of ['legacy', 'auto'] as const) {
  test(`official SDK ${mode} handshake and provider calls cover tools, resources and prompts`, {
    timeout: 10000,
  }, async t => {
    const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
    const { chunks, receive, providerRequest } = await import('@9z/mcp-shared/protocol')
    const origin = 'https://site.test'
    const caller = {
      userId: '29050931-dcc7-43cc-93e5-26c8086de6d9',
      authTime: 1,
      clientId: 'test',
      resource: `${origin}/mcp`,
      grantId: 'current',
      scopes: ['demo:read', 'web:read'],
    }
    let missing: 'NOT_FOUND' | 'UNAVAILABLE' = 'NOT_FOUND'
    const services: string[] = []
    const checks: (string | null | undefined)[] = []
    let allow = true
    const api = createEndpoint(
      origin,
      {
        async *stream(service, method, _data, options) {
          services.push(service)
          if (service === 'web') throw new RpcError(missing, 'HTTP only')
          assert.equal(method, 'mcp.provider')
          assert.ok(options?.input && options.signal)
          const request = providerRequest.parse(await receive(options.input(options.signal)))
          if ('kind' in request) assert.ok(service.startsWith(`mcp:${request.kind}:`))
          else assert.equal(service, 'demo')
          assert.deepEqual(request.caller.scopes, ['demo:read'])
          const reply =
            'kind' in request
              ? request.kind
              : ['tool', 'resource', 'prompt'].map(kind => ({
                  kind,
                  scope: 'demo:read',
                  name: `demo_${kind}`,
                  description: 'Example',
                  inputSchema: { type: 'object', properties: {} },
                  ...(kind === 'resource' && { uri: 'demo://example' }),
                }))
          yield* chunks(reply, options.signal)
        },
      },
      async () => ({ status: 400 }),
      async ({ scope, resource, token }) => {
        assert.equal(resource, caller.resource)
        assert.equal(token, 'test')
        checks.push(scope)
        return { ...caller, scopes: scope === undefined ? caller.scopes : scope && allow ? [scope] : [] }
      },
      async (kind, id) => {
        if (id !== (kind === 'resource' ? 'demo://example' : `demo_${kind}`)) return null
        return { name: `demo_${kind}`, scope: 'demo:read' }
      },
    )
    const client = new Client({ name: 'test', version: '1.0' }, { versionNegotiation: { mode } })
    t.after(async () => {
      await client.close()
      await api.close()
    })
    const transport = new StreamableHTTPClientTransport(new URL(caller.resource), {
      requestInit: { headers: { authorization: 'Bearer test' } },
      fetch: (url, init) => api.fetch(new Request(url, init)),
    })
    await client.connect(transport)
    missing = 'UNAVAILABLE'
    assert.equal((await client.callTool({ name: 'demo_tool' })).isError, undefined)
    await client.readResource({ uri: 'demo://example' })
    await client.getPrompt({ name: 'demo_prompt' })
    assert.deepEqual(
      services.map(s => s.split(':')[1]),
      ['tool', 'resource', 'prompt'],
    )
    assert.equal(checks.filter(scope => scope === 'demo:read').length, 3)
    assert.ok(!checks.includes(undefined))
    allow = false
    assert.equal((await client.callTool({ name: 'demo_tool' })).isError, true)
    assert.equal((await client.callTool({ name: 'unknown' })).isError, true)
    assert.equal(services.length, 3)
    allow = true
    missing = 'NOT_FOUND'
    assert.equal((await client.listTools()).tools[0].name, 'demo_tool')
    assert.equal((await client.listPrompts()).prompts[0].name, 'demo_prompt')
    assert.deepEqual((await client.listResourceTemplates()).resourceTemplates, [])
    assert.equal((await client.listResources()).resources[0].uri, 'demo://example')
    assert.equal((await client.callTool({ name: 'demo_tool' })).isError, undefined)
    const content = (await client.readResource({ uri: 'demo://example' })).contents[0]
    assert.ok('text' in content && content.text === 'resource')
    assert.equal((await client.getPrompt({ name: 'demo_prompt' })).messages[0].content.type, 'text')
    assert.deepEqual(services.slice(-3), services.slice(0, 3))
    missing = 'UNAVAILABLE'
    await assert.rejects(client.listTools())
  })
}
