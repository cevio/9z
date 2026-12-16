import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { request, type IncomingHttpHeaders, type OutgoingHttpHeaders } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { MIMEType } from 'node:util'
import { http, httpListener } from '@ainess/http'
import { httpControllers } from '@ainess/http/controllers'
import type { MicroClient } from '@ainess/micro'
import { buffer } from 'node:stream/consumers'
import { RpcMode, RpcError, rpcPayloadLimit } from '@ainess/rpc'
import { Context } from '@deepseek-ai/cordis'
import type { z } from 'zod'
import {
  decodeHomRequest,
  encodeHomResponse,
  encodeJson,
  type FieldValues,
  type HomRequest,
  publicHOMMethodsOperation,
} from '@9z/gateway-shared'
import { gatewayIngress, gatewayIngressSettingsSchema } from '../dist/http/ingress.js'
import { preserveGatewayTarget } from '../dist/http/route-matching.js'

interface Call {
  namespace: string
  operation: string
  data: HomRequest
  signal?: AbortSignal
  input?: AsyncIterable<Uint8Array>
}

const publishedMethods = [
  'posts',
  'posts.archive',
  { name: 'posts.cover', mode: RpcMode.ClientStream },
  'posts.drafts.item-42',
  'plain',
  'duplicate',
  'combined',
  'vendor',
]

async function start(
  t: TestContext,
  configure?: (directory: string) => {
    settings?: Partial<z.input<typeof gatewayIngressSettingsSchema>>
    reply?: (call: Call) => Promise<Uint8Array> | Uint8Array
  },
) {
  const directory = await mkdtemp(join(tmpdir(), 'nine-z-ingress-'))
  const { settings, reply } = configure?.(directory) ?? {}
  const calls: Call[] = []
  const client: MicroClient = {
    async request(namespace, operation, payload, options) {
      if (operation === publicHOMMethodsOperation) return encodeJson(publishedMethods)
      assert.ok(payload)
      const call = {
        namespace,
        operation,
        data: decodeHomRequest(payload),
        signal: options?.signal,
        input: options?.input?.(options.signal ?? new AbortController().signal),
      }
      calls.push(call)
      return reply?.(call) ?? encodeHomResponse({ status: 202, body: { accepted: true } })
    },
    async *stream() {},
    async close() {},
  }
  const ctx = new Context()
  t.after(async () => {
    try {
      await ctx.fiber.dispose()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
  await ctx.plugin(http).await()
  await ctx.plugin(preserveGatewayTarget).await()
  await ctx
    .plugin({
      apply: scope => {
        scope.provide('micro', client)
        const upload = gatewayIngressSettingsSchema.parse({ uploadDirectory: directory, ...settings })
        scope.provide('gatewaySettings', { initial: { upload } })
      },
    })
    .await()
  await ctx.plugin(gatewayIngress).await()
  assert.ok(ctx.get('gatewayIngress'), 'The HTTP Controller Loader requires the Gateway Ingress service')
  await ctx
    .plugin(
      httpControllers({
        directory: new URL('../dist/controllers/-/', import.meta.url),
        prefix: '/-',
        inject: ['gatewayIngress', 'micro'],
      }),
    )
    .await()
  await ctx.plugin(httpListener, { host: '127.0.0.1', port: 0 }).await()
  const address = ctx.http.address()
  assert.ok(address)
  return { calls, port: address.port, directory }
}

interface Reply {
  status: number
  body: string
  headers: IncomingHttpHeaders
  headersDistinct: Record<string, string[] | undefined>
}

function send(
  port: number,
  path: string,
  { method = 'GET', body, headers }: { method?: string; body?: string | Buffer; headers?: OutgoingHttpHeaders } = {},
) {
  return new Promise<Reply>((resolve, reject) => {
    const outgoing = request({ host: '127.0.0.1', port, path, method, headers }, incoming => {
      const chunks: Buffer[] = []
      incoming.on('data', (chunk: Buffer) => {
        chunks.push(chunk)
      })
      incoming.on('end', () =>
        resolve({
          status: incoming.statusCode ?? 0,
          body: Buffer.concat(chunks).toString(),
          headers: incoming.headers,
          headersDistinct: incoming.headersDistinct,
        }),
      )
      incoming.on('error', reject)
    })
    outgoing.on('error', reject)
    outgoing.end(body)
  })
}

test('forwards the exact micro path and request target with parsed JSON and end-to-end headers', async t => {
  const { calls, port } = await start(t, () => ({
    reply: () =>
      encodeHomResponse({
        status: 201,
        headers: {
          'set-cookie': ['one=1; Path=/', 'two=2; Path=/'],
          connection: ['x-hop'],
          'x-hop': ['omit'],
          'content-encoding': ['gzip'],
        },
        body: null,
      }),
  }))
  const target = '/-/blog/posts/drafts/item-42?tag=a&tag=b&search=foo?bar&empty='
  const reply = await send(port, target, {
    method: 'PATCH',
    body: JSON.stringify({ object: { values: [true, null] } }),
    headers: {
      'content-type': 'application/json',
      connection: 'x-private',
      'x-private': 'omit',
      'x-repeated': ['one', 'two'],
      cookie: 'session=example',
      authorization: 'Bearer example',
    },
  })
  assert.equal(reply.status, 201)
  assert.equal(reply.body, 'null')
  assert.deepEqual(reply.headers['set-cookie'], ['one=1; Path=/', 'two=2; Path=/'])
  assert.equal(reply.headers['x-hop'], undefined)
  assert.equal(reply.headers['content-encoding'], undefined)
  assert.equal(calls.length, 1)
  const call = calls[0]
  assert.equal(call.namespace, 'blog')
  assert.equal(call.operation, 'posts.drafts.item-42')
  assert.equal(call.data.method, 'PATCH')
  assert.equal(call.data.path, 'posts/drafts/item-42')
  assert.equal(call.data.requestTarget, target)
  assert.deepEqual({ ...call.data.rawQuery }, { tag: ['a', 'b'], search: ['foo?bar'], empty: [''] })
  assert.deepEqual(call.data.headers['x-repeated'], ['one', 'two'])
  assert.deepEqual(call.data.headers.cookie, ['session=example'])
  assert.deepEqual(call.data.headers.authorization, ['Bearer example'])
  assert.equal(call.data.headers['x-private'], undefined)
  assert.equal(call.data.headers['content-length'], undefined)
  assert.deepEqual(call.data.body, { object: { values: [true, null] } })
  assert.equal(reply.headers['x-request-id'], call.data.requestId)
  assert.ok(call.signal)
  assert.equal(call.data.kind, 'hom')
  for (const name of ['version', 'context'] as const) assert.equal(Object.hasOwn(call.data, name), false)
})

test('a Connection option cannot remove the only Authorization header and leave the Cookie', async t => {
  const { calls, port } = await start(t, () => ({}))
  const response = await send(port, '/-/blog/posts', {
    method: 'GET',
    headers: { cookie: 'session=fixture', authorization: 'Bearer invalid', connection: 'Authorization' },
  })
  assert.equal(response.status, 400)
  assert.equal(calls.length, 0)
})

test('preserves absent and null bodies, rejects malformed or oversized inputs, and returns 404 for unclaimed paths', async t => {
  const { calls, port } = await start(t, () => ({ settings: { maxJsonBytes: 16 } }))
  const endpoint = '/-/blog/posts'
  const post = (body: string | Buffer, type = 'application/json') =>
    send(port, endpoint, {
      method: 'POST',
      body,
      headers: { 'content-type': type },
    })
  assert.equal((await send(port, endpoint)).status, 202)
  assert.equal(calls[0].data.path, 'posts')
  assert.equal(Object.hasOwn(calls[0].data, 'body'), false)
  assert.equal((await post('null', 'Application/Problem+JSON; charset=utf-8')).status, 202)
  assert.equal(calls[1].data.body, null)
  assert.equal((await post('{')).status, 400)
  assert.equal((await post(Buffer.from([0x22, 0xff, 0x22]))).status, 400)
  assert.equal((await post('x', 'text/plain')).status, 415)
  assert.equal((await post('x', 'multipart/form-data')).status, 400)
  assert.equal((await post(JSON.stringify('x'.repeat(17)))).status, 413)
  assert.equal((await send(port, '/-/b%6cog/post')).status, 400)
  assert.equal((await send(port, '/-/unknown')).status, 404)
  assert.equal((await send(port, '/-/blog/internal-only', { method: 'POST', body: 'not multipart' })).status, 404)
  assert.equal(calls.length, 2)
})

test('uses api and upload as literal namespaces, without forwarding either as an ingress alias', async t => {
  const { calls, port } = await start(t)
  for (const namespace of ['api', 'upload']) {
    assert.equal((await send(port, `/-/${namespace}/blog/posts`)).status, 404)
    assert.equal((await send(port, `/-/${namespace}/posts`)).status, 202)
  }
  assert.deepEqual(
    calls.map(({ namespace, operation }) => [namespace, operation]),
    [
      ['api', 'posts'],
      ['upload', 'posts'],
    ],
  )
})

test('labels JSON responses with a single compatible Content-Type', async t => {
  const cases = new Map<string, { headers: FieldValues; type: string }>([
    ['plain', { headers: { 'content-type': ['text/plain'] }, type: 'application/json' }],
    [
      'duplicate',
      {
        headers: { 'Content-Type': ['application/problem+json'], 'content-type': ['application/json'] },
        type: 'application/json',
      },
    ],
    [
      'combined',
      { headers: { 'content-type': ['application/problem+json, application/json'] }, type: 'application/json' },
    ],
    [
      'vendor',
      {
        headers: { 'content-type': ['application/problem+json; charset=iso-8859-1; profile=sample'] },
        type: 'application/problem+json',
      },
    ],
  ])
  const { port } = await start(t, () => ({
    reply: ({ data }) =>
      data.method === 'HEAD'
        ? encodeHomResponse({ status: 200, headers: { 'content-type': ['text/plain'] } })
        : encodeHomResponse({ status: 200, headers: cases.get(data.path)?.headers, body: '您好' }),
  }))
  for (const [path, { type }] of cases) {
    const response = await send(port, `/-/blog/${path}`)
    assert.equal(response.status, 200, path)
    assert.equal(response.body, '"您好"', path)
    const types = response.headersDistinct['content-type']
    assert.ok(types, path)
    assert.equal(types.length, 1, path)
    const actual = new MIMEType(types[0])
    assert.equal(actual.essence, type, path)
    assert.equal(actual.params.get('charset'), 'utf-8', path)
    if (path === 'vendor') assert.equal(actual.params.get('profile'), 'sample')
  }
  const head = await send(port, '/-/blog/plain', { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(head.body, '')
  assert.equal(head.headers['content-type'], 'text/plain')
})

test('forwards nonempty paths for native Controller methods and rejects missing paths', async t => {
  const { calls, port } = await start(t)
  const inputs = [
    ['HEAD', '/-/blog/posts', 'posts'],
    ['OPTIONS', '/-/blog/posts/archive', 'posts/archive'],
    ['PROPFIND', '/-/blog/posts', 'posts'],
    ['QUERY', '/-/blog/posts', 'posts'],
  ]
  for (const [method, target] of inputs) {
    assert.equal((await send(port, target, { method })).status, 202)
  }
  assert.deepEqual(
    calls.map(({ data }) => [data.method, data.requestTarget, data.path]),
    inputs,
  )

  assert.equal((await send(port, '/-/%62log/post')).status, 400)
  for (const target of ['/-/blog', '/-/blog/', '/-/blog/posts/', '/-/blog//', '/-/blog/%2F//']) {
    assert.equal((await send(port, target)).status, 404, target)
  }
  assert.equal(calls.length, inputs.length)
})

test('stages multipart through the same HOM service path and forwards its HTTP method', async t => {
  const { calls, port } = await start(t)
  const form = new FormData()
  form.append('note', 'save')
  const response = await fetch(`http://127.0.0.1:${port}/-/blog/posts`, { method: 'PUT', body: form })
  assert.equal(response.status, 202)
  await response.text()
  assert.equal(calls[0].data.method, 'PUT')
  assert.equal(calls[0].data.path, 'posts')
  assert.deepEqual(calls[0].data.upload?.fields.note, ['save'])
})

test('limits the complete serialized HOM envelope and maps transport or malformed downstream replies', async t => {
  let fault: RpcError | undefined
  let reply = new TextEncoder().encode('invalid reply')
  const limit = rpcPayloadLimit('posts')
  const { calls, port } = await start(t, () => ({
    settings: { maxJsonBytes: limit * 2 },
    reply: () => {
      if (fault) throw fault
      return reply
    },
  }))
  const path = '/-/blog/posts'
  const tooLarge = await send(port, path, {
    method: 'POST',
    body: JSON.stringify('x'.repeat(limit - 10)),
    headers: { 'content-type': 'application/json' },
  })
  assert.equal(tooLarge.status, 413)
  assert.equal(calls.length, 0)
  fault = new RpcError('UNAVAILABLE')
  assert.equal((await send(port, path)).status, 503)
  fault = new RpcError('DEADLINE_EXCEEDED')
  assert.equal((await send(port, path)).status, 504)
  fault = undefined
  assert.equal((await send(port, path)).status, 502)
  for (const headers of [{ 'bad name': ['no'] }, { 'x-invalid': ['a\r\nb'] }, { location: ['/文章'] }]) {
    reply = encodeJson({ status: 200, headers })
    assert.equal((await send(port, path)).status, 502)
  }
})

test('writes file parts before dispatch, preserves repeated fields, and reclaims the staged reference', async t => {
  const { calls, port, directory } = await start(t, () => ({
    settings: { uploadTtlMs: 250 },
    async reply(call) {
      const upload = call.data.upload
      assert.ok(upload)
      assert.ok(call.input)
      assert.equal((await buffer(call.input)).toString(), 'hello')
      return encodeHomResponse({ status: 200 })
    },
  }))
  const form = new FormData()
  form.append('label', 'one')
  form.append('label', 'two')
  form.append('cover', new Blob(['hello'], { type: 'text/plain' }), '../../cover.txt')
  const response = await fetch(`http://127.0.0.1:${port}/-/blog/posts/cover`, { method: 'POST', body: form })
  assert.equal(response.status, 200)
  await response.text()
  assert.equal(calls[0].data.path, 'posts/cover')
  assert.equal(calls[0].operation, 'posts.cover')
  assert.equal(Object.hasOwn(calls[0].data, 'body'), false)
  const upload = calls[0].data.upload
  assert.ok(upload)
  assert.deepEqual({ ...upload.fields }, { label: ['one', 'two'] })
  assert.deepEqual(upload.files[0], {
    fieldName: 'cover',
    originalName: 'cover.txt',
    mediaType: 'text/plain',
    sizeBytes: 5,
  })
  await until(async () => (await readdir(directory)).length === 0)
})

test('only a published upload handler receives file bytes, in part order, even after the cleanup deadline', async t => {
  const { calls, port, directory } = await start(t, () => ({
    settings: { uploadTtlMs: 30 },
    async reply({ data, input }) {
      assert.deepEqual(
        data.upload?.files.map(file => file.sizeBytes),
        [1, 0, 2],
      )
      assert.ok(input)
      await new Promise(resolve => setTimeout(resolve, 90))
      assert.equal((await buffer(input)).toString(), 'abc')
      return encodeHomResponse({ status: 200 })
    },
  }))
  const form = new FormData()
  for (const value of ['a', '', 'bc']) form.append('content', new Blob([value]), 'x')
  const post = (target: string) => fetch(`http://127.0.0.1:${port}/-/blog/${target}`, { method: 'POST', body: form })
  assert.equal((await post('posts')).status, 400)
  assert.equal(calls.length, 0)
  assert.equal((await post('posts/cover')).status, 200)
  await until(async () => !(await readdir(directory)).length)
})

test('removes incomplete multipart writes on overflow, malformed input, and client abort', async t => {
  const { calls, port, directory } = await start(t, () => ({ settings: { maxUploadFileBytes: 16 } }))
  const path = '/-/blog/posts'
  const form = new FormData()
  form.append('cover', new Blob(['x'.repeat(17)]), 'cover.txt')
  const large = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', body: form })
  assert.equal(large.status, 413)
  await large.text()
  assert.deepEqual(await readdir(directory), [])

  const headers = { 'content-type': 'multipart/form-data; boundary=test' }
  const partial = '--test\r\nContent-Disposition: form-data; name="cover"; filename="cover.txt"\r\n\r\npartial'
  assert.equal((await send(port, path, { method: 'POST', body: partial, headers })).status, 400)
  assert.deepEqual(await readdir(directory), [])

  const outgoing = request({ host: '127.0.0.1', port, path, method: 'POST', headers })
  t.after(() => {
    outgoing.destroy()
  })
  outgoing.on('error', () => {})
  outgoing.write(partial)
  await until(async () => (await readdir(directory)).length === 1)
  outgoing.destroy()
  await until(async () => (await readdir(directory)).length === 0)
  assert.equal(calls.length, 0)
})

test('discards staged files if the parsed upload metadata cannot fit in a HOM frame', async t => {
  const { calls, port, directory } = await start(t)
  const form = new FormData()
  const fields = Math.ceil(rpcPayloadLimit('posts') / 8192)
  for (let index = 0; index < fields; index++) form.append('label', 'x'.repeat(8192))
  form.append('cover', new Blob(['complete']), 'cover.txt')
  const response = await fetch(`http://127.0.0.1:${port}/-/blog/posts`, { method: 'POST', body: form })
  assert.equal(response.status, 413)
  await response.text()
  assert.deepEqual(await readdir(directory), [])
  assert.equal(calls.length, 0)
})

test('cancels a downstream call and reclaims the Gateway staging directory', { timeout: 5000 }, async t => {
  const { calls, port, directory } = await start(t, () => ({
    async reply(call) {
      assert.ok(call.signal)
      await delay(15_000, undefined, { signal: call.signal })
      return encodeHomResponse({ status: 200 })
    },
  }))
  const upload = request({
    host: '127.0.0.1',
    port,
    method: 'POST',
    path: '/-/blog/posts/cover',
    headers: { 'content-type': 'multipart/form-data; boundary=test' },
  })
  t.after(() => {
    upload.destroy()
  })
  upload.on('error', () => {})
  upload.end(
    ['--test', 'Content-Disposition: form-data; name="cover"; filename="cover.txt"', '', 'ready', '--test--', ''].join(
      '\r\n',
    ),
  )
  await until(() => calls.length === 1)
  const call = calls[0]
  upload.destroy()
  await until(() => call.signal?.aborted === true)
  assert.ok(call.data.upload)
  await until(async () => (await readdir(directory)).length === 0)
})

async function until(predicate: () => boolean | Promise<boolean>) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await predicate()) return
    await delay(25)
  }
  assert.fail('Expected condition was not reached')
}
