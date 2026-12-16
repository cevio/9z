import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RpcServer, RpcMode, RpcPeer } from '@ainess/rpc'
import { pathToFileURL } from 'node:url'
import { decodeJson, publicHOMControllers, publicHOMMethodsOperation } from '@9z/gateway-shared'
import { loadMCP, mcpControllers } from '@9z/mcp-shared'
import { resolveMcpRoute } from '@9z/mcp-shared/http'
import { Context } from '@deepseek-ai/cordis'

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), '9z-mcp-'))
  const ctx = new Context()
  t.after(async () => {
    await ctx.fiber.dispose()
    await rm(directory, { recursive: true, force: true })
  })
  return { directory, ctx }
}

test('a failed MCP route check cancels the other in-flight replica checks', async t => {
  const events = new EventEmitter()
  const started = once(events, 'started')
  async function listen(handle: (call: { signal: AbortSignal }) => Promise<Uint8Array>) {
    const server = await RpcServer.listen({
      host: '127.0.0.1',
      port: 0,
      methods: [{ name: 'mcp.route', mode: RpcMode.Unary, handle }],
    })
    t.after(() => server.close())
    return server.address
  }
  const slow = await listen(async ({ signal }) => {
    events.emit('started')
    await once(signal, 'abort')
    events.emit('cancelled')
    return new Uint8Array()
  })
  const failed = await listen(async () => {
    await started
    return Buffer.from('{}')
  })
  const resolve = resolveMcpRoute({ list: async () => [slow, failed] })
  await Promise.all([
    once(events, 'cancelled', { signal: AbortSignal.timeout(1000) }),
    assert.rejects(resolve('tool', 'demo_read', new AbortController().signal), { name: 'ZodError' }),
  ])
})

test('loader imports only MCP controllers, filters by operation and rejects conflicts or cancellation', async t => {
  const { directory: path, ctx } = await fixture(t)
  const group = join(path, '(mcp)', 'documents')
  await mkdir(group, { recursive: true })
  const definition = `import {defineMCP} from '${import.meta.resolve('@9z/mcp-shared')}'
import {z} from '${import.meta.resolve('zod')}'
export default defineMCP({kind:'tool',name:'demo_read',scope:'demo:read',description:'Read',input:z.strictObject({q:z.string()}),handle:({q})=>({q})})`
  await writeFile(join(path, 'wrong.rpc.mjs'), 'throw Error()')
  await writeFile(join(group, 'invalid.mcp.mjs'), definition.replace('demo:read', 'demo:'))
  await assert.rejects(loadMCP(path, 'demo', ctx))
  await rm(join(group, 'invalid.mcp.mjs'))
  await writeFile(join(group, 'read.mcp.mjs'), definition)
  const caller = {
    userId: '7c71f643-7115-4343-9e3e-fe331c87c731',
    clientId: 'client',
    resource: 'https://example.org/mcp',
    grantId: 'grant',
    authTime: 1,
    scopes: ['demo:read'],
  }
  const registry = await loadMCP(path, 'demo', ctx)
  assert.equal(registry.list(caller).length, 1)
  await writeFile(
    join(group, 'prompt.mcp.mjs'),
    definition.replace("kind:'tool',name:'demo_read'", "kind:'prompt',name:'demo_prompt'"),
  )
  await writeFile(
    join(group, 'file.mcp.mjs'),
    definition
      .replace("kind:'tool',name:'demo_read'", "kind:'resource',name:'demo_file',uri:'docs://example/file'")
      .replace('q:z.string()', '')
      .replace('({q})=>({q})', "()=>'document'"),
  )
  const plugin = ctx.plugin(mcpControllers('demo', pathToFileURL(`${path}/`), []))
  await plugin.await()
  assert.equal(ctx.microServices[0], 'demo')
  const routes = ctx.microServices.slice(1)
  assert.equal(routes.length, 3)
  assert.ok(routes.every(key => key.startsWith('mcp:')))
  await rm(join(path, 'wrong.rpc.mjs'))
  const unrelated = ctx.plugin(publicHOMControllers({ directory: path }))
  await unrelated.await()
  assert.deepEqual(
    ctx.microControllers.map(method => method.name),
    [publicHOMMethodsOperation],
  )
  await unrelated.dispose()
  const controllers = ctx.plugin(publicHOMControllers({ directory: path, inject: ['mcpControllers'] }))
  await controllers.await()
  const methods = ctx.microControllers
  assert.deepEqual(methods.map(method => method.name).sort(), [publicHOMMethodsOperation, 'mcp.provider', 'mcp.route'])
  const route = methods.find(method => method.name === 'mcp.route')
  assert.equal(route?.mode, RpcMode.Unary)
  assert.equal(methods.find(method => method.name === 'mcp.provider')?.mode, RpcMode.Bidi)
  const listen = async (scope?: string) => {
    const server = await RpcServer.listen({
      host: '127.0.0.1',
      port: 0,
      methods: scope
        ? [
            {
              name: 'mcp.route',
              mode: RpcMode.Unary,
              handle: () => Buffer.from(JSON.stringify({ name: 'demo_read', scope })),
            },
          ]
        : methods,
    })
    t.after(() => server.close())
    return server.address
  }
  const replicas = [await listen(), await listen()]
  const peer = await RpcPeer.connect(replicas[0])
  try {
    assert.deepEqual(decodeJson(await peer.request(publicHOMMethodsOperation)), [])
  } finally {
    await peer.close()
  }
  const resolve = resolveMcpRoute({
    async list({ service }) {
      return routes.includes(service) ? replicas : []
    },
  })
  const signal = new AbortController().signal
  assert.deepEqual(await resolve('tool', 'demo_read', signal), { name: 'demo_read', scope: 'demo:read' })
  assert.equal(await resolve('prompt', 'demo_read', signal), null)
  assert.deepEqual(await resolve('prompt', 'demo_prompt', signal), { name: 'demo_prompt', scope: 'demo:read' })
  assert.deepEqual(await resolve('resource', 'docs://example/file', signal), { name: 'demo_file', scope: 'demo:read' })
  const resource = { kind: 'resource' as const, name: 'demo_file', uri: 'docs://example/file', input: {}, caller }
  assert.equal(await ctx.mcpControllers.invoke(resource), 'document')
  await assert.rejects(ctx.mcpControllers.invoke({ ...resource, uri: 'docs://example/stale' }))
  replicas.push(await listen('other:read'))
  await assert.rejects(resolve('tool', 'demo_read', signal), /Conflicting/)
  replicas.pop()
  replicas.push(await listen('demo:write'))
  await assert.rejects(resolve('tool', 'demo_read', signal), /Conflicting/)
  await assert.rejects(resolve('tool', 'demo_read', AbortSignal.abort()), { name: 'AbortError' })
  replicas.length = 0
  assert.equal(await resolve('tool', 'demo_read', signal), null)
  await controllers.dispose()
  assert.equal(ctx.get('microControllers'), undefined)
  await plugin.dispose()
  const plain = ctx.plugin(publicHOMControllers({ directory: path }))
  await plain.await()
  assert.deepEqual(
    ctx.microControllers.map(method => method.name),
    [publicHOMMethodsOperation],
  )
  await plain.dispose()
  assert.equal(ctx.get('microServices'), undefined)
  assert.deepEqual(registry.list({ ...caller, scopes: [] }), [])
  const call = { kind: 'tool' as const, name: 'demo_read', input: { q: 'ok' }, caller }
  assert.deepEqual(await registry.invoke(call), { q: 'ok' })
  await assert.rejects(registry.invoke({ ...call, input: { q: 3 } }))
  await assert.rejects(registry.invoke({ ...call, caller: { ...caller, scopes: [] } }))
  await assert.rejects(loadMCP(path, 'other', ctx))
  await writeFile(join(group, 'repeat.mcp.mjs'), definition)
  await assert.rejects(loadMCP(path, 'demo', ctx), /Duplicate/)
  await assert.rejects(loadMCP(path, 'demo', ctx, AbortSignal.abort()))
})

test('an existing RPC with an automatic MCP method name prevents assembly', async t => {
  const { directory, ctx } = await fixture(t)
  await mkdir(join(directory, 'mcp'))
  await writeFile(
    join(directory, 'mcp', 'route.rpc.mjs'),
    `export default () => ({ mode: ${RpcMode.Unary}, handle: () => new Uint8Array() })`,
  )
  await ctx.plugin(mcpControllers('demo', pathToFileURL(`${directory}/`), [])).await()
  const plugin = ctx.plugin(publicHOMControllers({ directory, inject: ['mcpControllers'] }))
  await assert.rejects(plugin.await(), /mcp\.route/)
  assert.equal(ctx.get('microControllers'), undefined)
})

test('the OAuth endpoint mounts without tool registration or public HTTP exposure', async t => {
  const { mcpOAuth } = await import('@9z/mcp-shared')
  const { oauthClient } = await import('@9z/mcp-shared/protocol')
  const { directory, ctx } = await fixture(t)
  const input = { action: 'revoke' as const, params: { token: 'example' } }
  const handler = ctx.plugin(
    mcpOAuth(
      () => async (command, signal) => {
        assert.ok(signal)
        assert.deepEqual(command, input)
        return { status: 200 }
      },
      [],
    ),
  )
  await handler.await()
  const controllers = ctx.plugin(publicHOMControllers({ directory, inject: ['mcpOAuth'] }))
  await controllers.await()
  assert.equal(ctx.get('microServices'), undefined)
  assert.deepEqual(ctx.microControllers.map(method => method.name).sort(), ['hom.list', 'mcp.oauth'])
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: ctx.microControllers })
  try {
    const peer = await RpcPeer.connect(server.address)
    try {
      assert.deepEqual(decodeJson(await peer.request(publicHOMMethodsOperation)), [])
      const send = oauthClient(
        { request: (_service, method, data, options) => peer.request(method, data, options) },
        'auth-center',
      )
      assert.deepEqual(await send(input), { status: 200 })
    } finally {
      await peer.close()
    }
  } finally {
    await server.close()
  }
  await handler.dispose()
  assert.equal(ctx.get('mcpOAuth'), undefined)
})
