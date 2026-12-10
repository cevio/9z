import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { RpcMode, RpcPeer, RpcServer } from '@ainess/rpc'
import { Context } from '@deepseek-ai/cordis'
import {
  decodeFrontNavigation,
  decodeGatewayRequest,
  decodeHomRequest,
  decodeHomResponse,
  decodeJson,
  decodeViewRequest,
  decodeViewResolution,
  encodeFrontNavigation,
  encodeHomRequest,
  encodeHomResponse,
  encodeJson,
  encodeViewRequest,
  encodeViewResolution,
  frontNavigationListMethod,
  frontNavigationService,
  listFrontNavigation,
  namespaceSchema,
  publicHOMControllers,
  publicHOMMethodsOperation,
  registerFrontNavigation,
} from '../dist/index.js'
import { gatewayHomPath, gatewayViewPath, normalizeGatewayViewPath } from '../dist/paths.js'
import type { FrontNavigation, HomRequest, ViewRequestInput } from '../dist/index.js'

const request: ViewRequestInput = {
  namespace: 'blog',
  method: 'GET',
  path: 'posts/a%2fb//c/../',
  requestTarget: '/-/blog/posts/a%2fb//c/../?tag=a&tag=b',
  rawQuery: { tag: ['a', 'b'] },
  headers: { 'x-test': ['one', 'two'] },
  requestId: 'r-1',
}
const target = { moduleId: 'blog', buildId: 'build-1', entryId: 'page' }

test('Gateway URL helpers use the declared prefixes without changing the service name', () => {
  assert.equal(gatewayHomPath('user-center', 'login'), '/-/user-center/login')
  assert.equal(gatewayHomPath('user-center'), '/-/user-center')
  assert.equal(gatewayViewPath('auth-center', 'start', { alternate: true }), '/~/auth-center/start')
  assert.equal(normalizeGatewayViewPath('/~/auth-center/start/'), '/auth-center/start')
  assert.equal(normalizeGatewayViewPath('/'), '/')
})

test('View and bodyless HOM carry different ingress kinds regardless of the raw URL', () => {
  const view = encodeViewRequest(request)
  const hom = encodeHomRequest(request)
  assert.notDeepEqual(view, hom)
  assert.equal(decodeGatewayRequest(view).kind, 'view')
  assert.equal(decodeGatewayRequest(hom).kind, 'hom')
  assert.throws(() => decodeViewRequest(hom))
  assert.throws(() => decodeHomRequest(view))
})

test('HOM and view codecs preserve wire data and reject incompatible shapes', () => {
  const body = { ['__proto__']: 'ordinary field', items: [null, true] }
  const message: Uint8Array<ArrayBuffer> = encodeHomRequest({ ...request, body })
  assert.deepEqual(decodeHomRequest(message), { ...request, kind: 'hom', body })
  const upload: HomRequest = {
    ...request,
    kind: 'hom',
    method: 'POST',
    upload: {
      fields: { topic: ['a', 'b'] },
      files: [{ fileKey: 'temporary/f-1', fieldName: 'cover', originalName: '图像.png', sizeBytes: 5 }],
    },
  }
  assert.deepEqual(decodeHomRequest(encodeHomRequest(upload)), upload)
  assert.throws(() => decodeHomRequest(encodeJson({ ...upload, body: null })))
  assert.throws(() => decodeHomRequest(encodeJson({ ...request, rawQuery: 'tag=a&tag=b' })))
  const response = { status: 201, headers: { 'set-cookie': ['one=1', 'two=2'] }, body }
  assert.deepEqual(decodeHomResponse(encodeHomResponse(response)), response)
  assert.throws(() => encodeHomResponse({ status: 200, headers: { a: ['x\r\ny'] } }))
  assert.throws(() => decodeJson(Uint8Array.of(0xff)))
  assert.deepEqual(decodeViewRequest(encodeViewRequest(request)), { ...request, kind: 'view' })
  assert.throws(() => decodeViewRequest(encodeJson({ ...request, surface: 'admin' })))
  const view = {
    status: 200 as const,
    slots: [{ target, input: { path: request.path } }],
  }
  assert.deepEqual(decodeViewResolution(encodeViewResolution(view)), view)
  assert.throws(() => decodeViewResolution(encodeJson({ ...view, slots: [{ target, service: 'blog' }] })))
  assert.deepEqual(decodeViewResolution(encodeViewResolution({ status: 404 })), { status: 404 })
  const redirect = { status: 308 as const, location: '/blog/posts' }
  assert.deepEqual(decodeViewResolution(encodeViewResolution(redirect)), redirect)
  assert.equal(namespaceSchema.safeParse('blog.v2~1').success, true)
  assert.equal(namespaceSchema.safeParse('..').success, false)
  assert.equal(namespaceSchema.safeParse('blog%2Fposts').success, false)
})

test('HOM upload file keys stay relative to the shared staging directory', () => {
  const upload = (fileKey: string): HomRequest => ({
    ...request,
    kind: 'hom',
    upload: { fields: {}, files: [{ fileKey, fieldName: 'sample', originalName: 'sample.txt', sizeBytes: 1 }] },
  })
  const safe = upload('hom-900000-c155c638-5636-45a1-9dd0-51fb28498c08/cbf73f35-80cc-432d-92f3-0e0acf24257b')
  assert.deepEqual(decodeHomRequest(encodeHomRequest(safe)), safe)
  const named = upload('temporary/图像 01.png')
  assert.deepEqual(decodeHomRequest(encodeHomRequest(named)), named)
  for (const key of [
    '/fixtures/item.txt',
    '../fixtures/item.txt',
    'stage/../item.txt',
    'stage/./item.txt',
    'stage//item.txt',
    'stage/.. /item.txt',
    'stage/NUL.txt',
    'stage/COM¹',
    'stage/LPT².txt',
    'C:item.txt',
    'C:/fixtures/item.txt',
    'stage\\item.txt',
  ]) {
    assert.throws(() => encodeHomRequest(upload(key)), { name: 'ZodError' }, key)
    assert.throws(() => decodeHomRequest(encodeJson(upload(key))), { name: 'ZodError' }, key)
  }
})

test('view redirects accept only Set-Cookie and no-store headers', () => {
  const invalid = { status: 400 as const }
  assert.deepEqual(decodeViewResolution(encodeViewResolution(invalid)), invalid)
  const redirect = { status: 302 as const, location: '/blog/posts' }
  const headers = {
    'set-cookie': ['one=1; Path=/', 'two=2; Path=/'],
    'cache-control': ['no-store'] as ['no-store'],
  }
  const response = { ...redirect, headers }
  assert.deepEqual(decodeViewResolution(encodeViewResolution(response)), response)
  for (const invalidHeaders of [
    { 'set-cookie': ['one=1\r\nX-Test: injected'] },
    { 'cache-control': ['public'] },
    { 'cache-control': ['no-store', 'no-store'] },
    { 'x-test': ['extra'] },
  ]) {
    assert.throws(() => decodeViewResolution(encodeJson({ ...redirect, headers: invalidHeaders })), {
      name: 'ZodError',
    })
  }
  assert.throws(() => decodeViewResolution(encodeJson({ status: 400, headers })), { name: 'ZodError' })
})

test('navigation uses the known RPC operations and carries empty withdrawal revisions', async () => {
  const snapshot: FrontNavigation = {
    namespace: 'blog',
    revision: 2,
    entries: [
      { id: 'article', title: '文章', path: 'posts/%2F//special', order: 2 },
      { id: 'new', title: '精选', rsc: target },
    ],
  }
  const withdrawal = { ...snapshot, revision: 3, entries: [] }
  assert.deepEqual(decodeFrontNavigation(encodeFrontNavigation(withdrawal)), withdrawal)
  assert.throws(() => encodeFrontNavigation({ ...snapshot, entries: [{ id: 'missing', title: '缺少目标' }] }))
  const sent: unknown[] = []
  const client = {
    async request(service: string, method: string, bytes?: Uint8Array, options?: unknown) {
      sent.push({ service, method, body: bytes && decodeJson(bytes), options })
      return encodeJson(method === frontNavigationListMethod ? [snapshot] : null)
    },
  }
  const options = { timeoutMs: 100 }
  await registerFrontNavigation(client, withdrawal, options)
  assert.deepEqual(await listFrontNavigation(client, options), [snapshot])
  assert.deepEqual(sent, [
    { service: frontNavigationService, method: '~.navigation.home.publish', body: withdrawal, options },
    { service: frontNavigationService, method: '~.navigation.home.list', body: undefined, options },
  ])
})

async function fixtures(t: TestContext, declarations: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'hom-controller-'))
  t.after(() => rm(root, { force: true, recursive: true }))
  await writeFile(join(root, 'package.json'), '{"type":"module"}')
  await Promise.all(
    Object.entries(declarations).map(async ([name, source]) => {
      const file = join(root, name)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, source)
    }),
  )
  return root
}

test('the public catalogue comes from file-loaded declarations and internal handlers reject Gateway requests', async t => {
  const library = JSON.stringify(new URL('../dist/index.js', import.meta.url).href)
  const directory = await fixtures(t, {
    'posts/latest.rpc.js': `import { definePublicHOMController, encodeJson } from ${library}
      export default definePublicHOMController(() => ({ mode: ${RpcMode.Unary}, handle({data}) {
        return encodeJson({ kind: data.kind, path: data.path })
      } }), 'view')`,
    'internal.rpc.js': `import { encodeJson } from ${library}
      let calls = 0
      export default () => ({ mode: ${RpcMode.Unary}, handle() { return encodeJson(++calls) } })`,
  })
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  await ctx.plugin(publicHOMControllers({ directory })).await()
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: ctx.microControllers })
  t.after(() => server.close())
  const client = await RpcPeer.connect(server.address)
  try {
    assert.deepEqual(decodeJson(await client.request(publicHOMMethodsOperation)), ['posts.latest'])
    const publicPayload = encodeViewRequest({ ...request, path: 'posts/latest' })
    assert.deepEqual(decodeJson(await client.request('posts.latest', publicPayload)), {
      kind: 'view',
      path: 'posts/latest',
    })
    await assert.rejects(client.request('posts.latest', encodeHomRequest(request)), { code: 'NOT_FOUND' })
    await assert.rejects(client.request('posts.latest', encodeJson({ invalid: true })), { code: 'INVALID_ARGUMENT' })
    await assert.rejects(client.request('internal', publicPayload), { code: 'NOT_FOUND' })
    assert.equal(decodeJson(await client.request('internal', encodeJson({ kind: 'view', internal: true }))), 1)
  } finally {
    await client.close()
  }
})
