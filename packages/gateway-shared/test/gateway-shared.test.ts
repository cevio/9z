import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { RpcError, RpcMode, RpcPeer, RpcServer, rpcPayloadLimit } from '@ainess/rpc'
import { Context } from '@deepseek-ai/cordis'
import {
  allowsSameOriginRequest,
  decodeFrontNavigation,
  decodeGatewayRequest,
  decodeHomRequest,
  decodeHomResponse,
  decodeJson,
  decodeViewRequest,
  definePageController,
  encodeFrontNavigation,
  encodeHomRequest,
  encodeHomResponse,
  encodeJson,
  encodeViewRequest,
  findPublicHOMRpc,
  frontNavigationListMethod,
  frontNavigationService,
  forwardScopedPage,
  listFrontNavigation,
  namespaceSchema,
  openPublicPage,
  publicHOMControllers,
  publicHOMMethodsOperation,
  registerFrontNavigation,
  rpcFailureStatus,
  scopedPageMethod,
  splitScopedPagePath,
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
  assert.equal(gatewayViewPath('auth-center', 'start'), '/auth-center/start')
  assert.equal(normalizeGatewayViewPath('/auth-center/start/'), '/auth-center/start')
  assert.equal(normalizeGatewayViewPath('/~/auth-center/start/'), '/~/auth-center/start')
  assert.equal(normalizeGatewayViewPath('/'), '/')
})

test('same-origin checks allow headerless clients and require unambiguous browser metadata', () => {
  const origin = ['https://site.example']
  const site = { 'sec-fetch-site': ['same-origin'] }
  assert.ok(allowsSameOriginRequest({}))
  assert.ok(allowsSameOriginRequest(site))
  assert.ok(allowsSameOriginRequest({ ...site, origin }))
  assert.equal(allowsSameOriginRequest({ origin }), false)
  assert.equal(allowsSameOriginRequest({ 'sec-fetch-site': ['same-site'] }), false)
  assert.equal(allowsSameOriginRequest({ 'sec-fetch-site': ['same-origin', 'same-origin'] }), false)
  assert.equal(allowsSameOriginRequest({ ...site, origin: [...origin, ...origin] }), false)
  assert.equal(allowsSameOriginRequest({ ...site, origin: ['https://site.example/page'] }), false)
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

test('view redirects accept only Set-Cookie and no-store headers', async () => {
  const operation = 'view.latest'
  const payload = encodeViewRequest(request)
  const open = (metadata: unknown) =>
    openPublicPage(
      {
        async request() {
          return encodeJson([operation])
        },
        async *stream() {
          yield encodeJson(metadata)
        },
      },
      { namespace: 'blog', operation },
      payload,
    )
  assert.deepEqual(await open({ status: 400 }), { status: 400 })
  const redirect = { status: 302 as const, location: '/blog/posts' }
  const headers = {
    'set-cookie': ['one=1; Path=/', 'two=2; Path=/'],
    'cache-control': ['no-store'] as ['no-store'],
  }
  const response = { ...redirect, headers }
  assert.deepEqual(await open(response), response)
  for (const invalidHeaders of [
    { 'set-cookie': ['one=1\r\nX-Test: injected'] },
    { 'cache-control': ['public'] },
    { 'cache-control': ['no-store', 'no-store'] },
    { 'x-test': ['extra'] },
  ]) {
    await assert.rejects(open({ ...redirect, headers: invalidHeaders }), { code: 'INTERNAL' })
  }
  await assert.rejects(open({ status: 400, headers }), { code: 'INTERNAL' })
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
    { service: frontNavigationService, method: 'navigation.home.publish', body: withdrawal, options },
    { service: frontNavigationService, method: 'navigation.home.list', body: undefined, options },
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
      } }))`,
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
    assert.equal(publicHOMMethodsOperation, 'hom.list')
    assert.deepEqual(decodeJson(await client.request(publicHOMMethodsOperation)), ['posts.latest'])
    const publicPayload = encodeHomRequest({ ...request, path: 'posts/latest' })
    assert.deepEqual(decodeJson(await client.request('posts.latest', publicPayload)), {
      kind: 'hom',
      path: 'posts/latest',
    })
    await assert.rejects(client.request('posts.latest', encodeViewRequest(request)), { code: 'NOT_FOUND' })
    await assert.rejects(client.request('posts.latest', encodeJson({ invalid: true })), { code: 'INVALID_ARGUMENT' })
    const upload = encodeHomRequest({ ...request, upload: { fields: {}, files: [] } })
    for (const data of [publicPayload, upload, encodeViewRequest(request)]) {
      await assert.rejects(client.request('internal', data), { code: 'NOT_FOUND' })
    }
    const internal = [
      undefined,
      Uint8Array.of(0xff),
      encodeJson({ action: 'identity', input: { cookie: 'test' } }),
      encodeJson({ kind: 'view', internal: true }),
      encodeJson({ kind: 'hom', internal: true }),
      Buffer.from(`{"kind":"hom","internal":true,"body":${'['.repeat(5000)}0${']'.repeat(5000)}}`),
    ]
    for (const [index, data] of internal.entries()) {
      assert.equal(decodeJson(await client.request('internal', data)), index + 1)
    }
  } finally {
    await client.close()
  }
})

test('a page and a HOM controller at the same path register separate methods and the page streams Flight', async t => {
  const library = JSON.stringify(new URL('../dist/index.js', import.meta.url).href)
  const directory = await fixtures(t, {
    'posts/latest.rsc.js': `import { definePageController } from ${library}
      export let opened = 0
      export let closed = 0
      export default definePageController(() => ({ data }) => ({
        status: 200,
        title: data.path,
        target: { moduleId: 'blog', buildId: 'build-1', entryId: 'page' },
        openStream() {
          opened++
          if (data.rawQuery.fail) throw new Error('Renderer failed to start')
          return {
            flight: (async function* () { yield Uint8Array.of(0xff); yield Uint8Array.of(0) })(),
            async close() { closed++ },
          }
        },
      }))`,
    'posts/latest.rpc.js': `import { definePublicHOMController, encodeHomResponse } from ${library}
      export default definePublicHOMController(() => ({ mode: ${RpcMode.Unary},
        handle() { return encodeHomResponse({ status: 201 }) },
      }))`,
  })
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  await ctx
    .plugin(
      publicHOMControllers({
        directory,
        authorizePage:
          () =>
          ({ data }) =>
            data.rawQuery.denied ? { status: 403 } : undefined,
      }),
    )
    .await()
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: ctx.microControllers })
  t.after(() => server.close())
  const client = await RpcPeer.connect(server.address)
  const renders = (await import(pathToFileURL(join(directory, 'posts/latest.rsc.js')).href)) as {
    opened: number
    closed: number
  }
  try {
    const micro = {
      request: (_namespace: string, operation: string, data?: Uint8Array) => client.request(operation, data),
      stream: (_namespace: string, operation: string, data?: Uint8Array) => client.stream(operation, data),
    }
    const page = { namespace: 'blog', operation: 'view.posts.latest' }
    const input = { ...request, path: 'posts/latest' }
    assert.deepEqual(decodeJson(await client.request(publicHOMMethodsOperation)), ['posts.latest', page.operation])
    assert.deepEqual(decodeHomResponse(await client.request('posts.latest', encodeHomRequest(input))), { status: 201 })
    await assert.rejects(client.stream(page.operation, encodeHomRequest(input)).next(), { code: 'NOT_FOUND' })
    assert.equal(await findPublicHOMRpc(micro, page), undefined)
    const response = await openPublicPage(micro, page, encodeViewRequest(input))
    assert.equal(response.status, 200)
    assert.ok('stream' in response)
    assert.deepEqual(response.target, target)
    assert.equal(response.title, 'posts/latest')
    const chunks = []
    for await (const chunk of response.stream.flight) chunks.push(Array.from(chunk))
    assert.deepEqual(chunks, [[0xff], [0]])
    assert.deepEqual([renders.opened, renders.closed], [1, 1])

    const head = await openPublicPage(
      micro,
      page,
      encodeViewRequest({ ...input, method: 'HEAD', rawQuery: { fail: ['1'] } }),
    )
    assert.equal(head.status, 200)
    assert.ok('stream' in head)
    assert.deepEqual(head.target, target)
    assert.equal(head.title, 'posts/latest')
    assert.equal((await head.stream.flight[Symbol.asyncIterator]().next()).done, true)
    assert.deepEqual([renders.opened, renders.closed], [1, 1])
    await assert.rejects(openPublicPage(micro, page, encodeViewRequest({ ...input, rawQuery: { fail: ['1'] } })), {
      code: 'INTERNAL',
    })
    assert.deepEqual(await openPublicPage(micro, page, encodeViewRequest({ ...input, rawQuery: { denied: ['1'] } })), {
      status: 403,
    })
    assert.deepEqual([renders.opened, renders.closed], [2, 1])
    await assert.rejects(
      openPublicPage(micro, { ...page, operation: 'view.posts.missing' }, encodeViewRequest(input)),
      {
        code: 'NOT_FOUND',
      },
    )
  } finally {
    await client.close()
  }
})

test('an invalid page metadata frame closes the response stream', async () => {
  let closed = false
  const operation = 'view.latest'
  const micro = {
    async request() {
      return encodeJson([operation])
    },
    async *stream() {
      try {
        yield encodeJson({ status: 200, target: {} })
        assert.fail('Unexpected read of Flight data after invalid metadata')
      } finally {
        closed = true
      }
    },
  }
  await assert.rejects(openPublicPage(micro, { namespace: 'blog', operation }, encodeViewRequest(request)), {
    code: 'INTERNAL',
  })
  assert.equal(closed, true)
})

test('published page scopes relay a nested page over real RPC and exact methods win', async t => {
  const library = JSON.stringify(new URL('../dist/index.js', import.meta.url).href)
  const rpc = JSON.stringify(import.meta.resolve('@ainess/rpc'))
  const pageSource = `import { definePageController, encodeJson } from ${library}
    import { RpcError } from ${rpc}
    export default definePageController(() => ({ data }) => ({
      status: 200,
      title: data.namespace,
      target: { moduleId: data.namespace, buildId: 'build-1', entryId: 'page' },
      openStream() {
        if (data.method === 'HEAD') throw new Error('HEAD opened a stream')
        if (data.rawQuery.capacity) throw new RpcError('RESOURCE_EXHAUSTED', 'Provider capacity exhausted')
        return {
          flight: (async function* () { yield encodeJson(data) })(),
          async close() {},
        }
      },
    }))`
  const scoped = definePageController(() => call => {
    const next = splitScopedPagePath(call.data.path)
    return next ? forwardScopedPage(micro, call, next) : { status: 404 }
  })
  const peers = new Map<string, RpcPeer>()
  function peer(namespace: string) {
    const client = peers.get(namespace)
    assert.ok(client, namespace)
    return client
  }
  const micro = {
    request: (namespace: string, operation: string, data?: Uint8Array) => peer(namespace).request(operation, data),
    stream: (namespace: string, operation: string, data?: Uint8Array) => peer(namespace).stream(operation, data),
  }
  for (const [namespace, pages] of [
    ['portal', ['inner/local.rsc.js']],
    ['inner', ['overview.rsc.js']],
    ['leaf.v2', ['users/list.rsc.js', 'users/registered/members.rsc.js']],
  ] as const) {
    const directory = await fixtures(t, Object.fromEntries(pages.map(file => [file, pageSource])))
    const ctx = new Context()
    t.after(() => ctx.fiber.dispose())
    await ctx
      .plugin(
        publicHOMControllers({
          directory,
          scopePage: namespace === 'leaf.v2' ? undefined : scoped,
          authorizePage:
            () =>
            ({ data }) =>
              data.rawQuery.denied ? { status: 403 } : undefined,
        }),
      )
      .await()
    const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: ctx.microControllers })
    t.after(() => server.close())
    const client = await RpcPeer.connect(server.address)
    t.after(() => client.close())
    peers.set(namespace, client)
  }

  const path = 'inner/leaf.v2/users/list'
  const input = { ...request, namespace: 'portal', path, requestTarget: `/portal/${path}?tag=a&tag=b` }
  const open = (options: Partial<ViewRequestInput> = {}) =>
    openPublicPage(
      micro,
      { namespace: input.namespace, path: options.path ?? path },
      encodeViewRequest({
        ...input,
        ...options,
      }),
    )

  const page = await open()
  assert.equal(page.status, 200)
  assert.ok('stream' in page)
  assert.equal(page.title, 'leaf.v2')
  assert.deepEqual(page.providers, ['inner', 'leaf.v2'])
  const chunks: unknown[] = []
  for await (const chunk of page.stream.flight) chunks.push(decodeJson(chunk))
  assert.deepEqual(chunks, [{ ...input, kind: 'view', namespace: 'leaf.v2', path: 'users/list' }])

  const head = await open({ method: 'HEAD' })
  assert.ok('stream' in head)
  assert.deepEqual(head.providers, ['inner', 'leaf.v2'])
  assert.equal((await head.stream.flight[Symbol.asyncIterator]().next()).done, true)
  assert.deepEqual(await open({ rawQuery: { denied: ['1'] } }), { status: 403 })

  const exact = await open({ path: 'inner/local' })
  assert.ok('stream' in exact)
  assert.equal(exact.title, 'portal')
  assert.equal(exact.providers, undefined)
  await exact.stream.close()
  await assert.rejects(open({ path: '$scope' }), { code: 'NOT_FOUND' })

  // A leaf's longer method can have less capacity than the scope even after removing the prefixes.
  const leafPath = 'users/registered/members'
  const capacityPath = `inner/leaf.v2/${leafPath}`
  const requestTarget = `/portal/${capacityPath}?pad=`
  const empty = { ...input, path: capacityPath, requestTarget, rawQuery: { pad: [''] } }
  const limit = rpcPayloadLimit(scopedPageMethod)
  const padding = 'x'.repeat(Math.floor((limit - encodeViewRequest(empty).byteLength) / 2))
  const padded = { ...empty, requestTarget: requestTarget + padding, rawQuery: { pad: [padding] } }
  assert.ok(encodeViewRequest(padded).byteLength <= limit)
  assert.ok(
    encodeViewRequest({ ...padded, namespace: 'leaf.v2', path: leafPath }).byteLength >
      rpcPayloadLimit('view.users.registered.members'),
  )
  assert.deepEqual(await open(padded), { status: 413 })
  await assert.rejects(
    open({ rawQuery: { capacity: ['1'] } }),
    (error: unknown) =>
      error instanceof RpcError && error.code === 'RESOURCE_EXHAUSTED' && rpcFailureStatus(error) === 502,
  )
})

test('rejects a scope continuation which did not consume the current namespace', async () => {
  const data = decodeViewRequest(encodeViewRequest({ ...request, path: 'inner/users/list' }))
  const signal = new AbortController().signal
  let calls = 0
  const micro = {
    async request() {
      calls++
      return encodeJson(['view.$scope', 'view.users.list'])
    },
    async *stream() {
      calls++
      yield encodeJson({ status: 403 })
    },
  }
  for (const next of [
    { namespace: 'other', path: 'users/list' },
    { namespace: 'inner', path: 'inner/users/list' },
    { namespace: 'inner', path: 'list' },
  ]) {
    await assert.rejects(forwardScopedPage(micro, { data, signal }, next), { name: 'TypeError' })
  }
  assert.equal(calls, 0)
})

test('unexpected or invalid provider chains close their page streams', async () => {
  const path = 'inner/leaf/users/list'
  for (const [methods, providers, route] of [
    [['view.$scope'], ['other'], { path }],
    [['view.$scope'], ['inner', 'leaf', 'users', 'list'], { path }],
    [['view.inner.leaf.users.list'], ['inner'], { path }],
    [['view.inner.leaf.users.list'], ['inner'], { operation: 'view.inner.leaf.users.list' }],
  ] as const) {
    let closed = false
    const micro = {
      async request() {
        return encodeJson(methods)
      },
      async *stream() {
        try {
          yield encodeJson({ status: 200, target, providers })
          assert.fail('Unexpected Flight read after rejected providers')
        } finally {
          closed = true
        }
      },
    }
    await assert.rejects(openPublicPage(micro, { namespace: 'portal', ...route }, encodeViewRequest(request)), {
      code: 'INTERNAL',
    })
    assert.equal(closed, true)
  }
})

test('an opted-in page provider streams its own errors while preserving status and HEAD', async t => {
  const library = JSON.stringify(new URL('../dist/index.js', import.meta.url).href)
  const rpc = JSON.stringify(import.meta.resolve('@ainess/rpc'))
  const directory = await fixtures(t, {
    'overview.rsc.js': `import { definePageController } from ${library}
      import { RpcError } from ${rpc}
      export default definePageController(() => ({ data }) => {
        if (data.rawQuery.stage?.[0] === 'controller') throw new Error('Controller failure')
        return {
          status: 200,
          target: ${JSON.stringify(target)},
          openStream() {
            if (data.rawQuery.stage?.[0] === 'open') throw new RpcError('UNAVAILABLE', 'Renderer unavailable')
            return {
              flight: (async function* () {
                yield Uint8Array.of(1)
                throw new Error('Flight failure after metadata')
              })(),
              async close() {},
            }
          },
        }
      })`,
  })
  const failures: number[] = []
  let opened = 0
  let closed = 0
  const errorTarget = { ...target, entryId: 'error' }
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  await ctx
    .plugin(
      publicHOMControllers({
        directory,
        authorizePage:
          () =>
          ({ data }) => {
            switch (data.rawQuery.stage?.[0]) {
              case 'denied':
                return { status: 403 }
              case 'redirect':
                return { status: 302, location: '/login' }
              case 'authorization':
                throw new RpcError('DEADLINE_EXCEEDED', 'Authorization timed out')
            }
          },
        renderPageError:
          () =>
          ({ status }, { data }) => {
            failures.push(status)
            return {
              status,
              target: errorTarget,
              title: 'Page error',
              openStream() {
                opened++
                if (data.rawQuery.fallbackFails) throw new Error('Error renderer failed')
                return {
                  flight: (async function* () {
                    yield Uint8Array.of(2)
                  })(),
                  async close() {
                    closed++
                  },
                }
              },
            }
          },
      }),
    )
    .await()
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: ctx.microControllers })
  t.after(() => server.close())
  const client = await RpcPeer.connect(server.address)
  try {
    const micro = {
      request: (_namespace: string, operation: string, data?: Uint8Array) => client.request(operation, data),
      stream: (_namespace: string, operation: string, data?: Uint8Array) => client.stream(operation, data),
    }
    const page = { namespace: 'blog', operation: 'view.overview' }
    const open = (options: Partial<ViewRequestInput> = {}) =>
      openPublicPage(micro, page, encodeViewRequest({ ...request, path: 'overview', ...options }))

    const head = await open({ method: 'HEAD', rawQuery: { stage: ['denied'] } })
    assert.equal(head.status, 403)
    assert.ok('stream' in head)
    assert.deepEqual(head.target, errorTarget)
    assert.equal((await head.stream.flight[Symbol.asyncIterator]().next()).done, true)
    assert.deepEqual([opened, closed], [0, 0])

    for (const [stage, status] of [
      ['denied', 403],
      ['controller', 500],
      ['open', 503],
      ['authorization', 504],
    ] as const) {
      const response = await open({ rawQuery: { stage: [stage] } })
      assert.equal(response.status, status)
      assert.ok('stream' in response)
      assert.deepEqual(response.target, errorTarget)
      assert.equal(response.title, 'Page error')
      const chunks: number[][] = []
      for await (const chunk of response.stream.flight) chunks.push(Array.from(chunk))
      assert.deepEqual(chunks, [[2]])
    }
    assert.deepEqual(failures, [403, 403, 500, 503, 504])
    assert.deepEqual([opened, closed], [4, 4])
    assert.deepEqual(await open({ rawQuery: { stage: ['redirect'] } }), { status: 302, location: '/login' })
    await assert.rejects(open({ rawQuery: { stage: ['denied'], fallbackFails: ['1'] } }), { code: 'INTERNAL' })
    assert.deepEqual(failures, [403, 403, 500, 503, 504, 403])

    const response = await open()
    assert.equal(response.status, 200)
    assert.ok('stream' in response)
    const flight = response.stream.flight[Symbol.asyncIterator]()
    assert.deepEqual(Array.from((await flight.next()).value), [1])
    await assert.rejects(flight.next(), { code: 'INTERNAL' })
    assert.deepEqual(failures, [403, 403, 500, 503, 504, 403])
  } finally {
    await client.close()
  }
})
