import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { maxHeaderSize } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import { registerAdminNavigation } from '@9z/admin-shared'
import {
  decodeGatewayRequest,
  decodeViewRequest,
  encodeHomResponse,
  encodeJson,
  encodeViewRequest,
  frontNavigationListMethod,
  frontNavigationService,
  listFrontNavigation,
  publicHOMMethodsOperation,
  registerFrontNavigation,
} from '@9z/gateway-shared'
import { ConfigCenterServer } from '@ainess/config-center-server'
import type {} from '@ainess/ioredis'
import { listenMicro } from '@ainess/micro'
import { RegistryClient } from '@ainess/registry-client'
import { RegistryServer } from '@ainess/registry-server'
import { RpcError, type RpcMethod, RpcMode, rpcPayloadLimit } from '@ainess/rpc'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { createRscRpcMethod } from '@ainess/rsc/micro'
import { createElement } from 'react'
import { createWebsiteGateway } from '../dist/ainess.config.js'
import { createGatewayApp } from '../dist/app.js'
import { readRscMounts, rscMountSchema } from '../dist/views/rsc-mounts.js'

const host = '127.0.0.1'

test('Gateway file Controllers declare only the canonical View and HOM routes', async () => {
  for (const prefix of ['', '-/']) {
    await access(new URL(`../dist/controllers/${prefix}[namespace]/[...paths].controller.js`, import.meta.url))
  }
  await assert.rejects(access(new URL('../dist/controllers/~/[namespace]/[...paths].controller.js', import.meta.url)), {
    code: 'ENOENT',
  })
  for (const segment of ['api', 'upload']) {
    await assert.rejects(
      access(new URL(`../dist/controllers/-/${segment}/[namespace]/[...paths].controller.js`, import.meta.url)),
      { code: 'ENOENT' },
    )
  }
})

test('RSC mount directories stay inside the published rsc directory', () => {
  for (const directory of ['rsc/control/build-1', 'rsc/blog.v2/build-2']) {
    assert.deepEqual(rscMountSchema.parse({ service: 'control', directory }), { service: 'control', directory })
  }
  for (const directory of [
    '../shared-artifact',
    'rsc/../outside',
    'rsc/',
    'rsc/build-1',
    'rsc/control/build-1/extra',
  ]) {
    assert.throws(() => rscMountSchema.parse({ service: 'control', directory }))
  }
})

test('Gateway shares navigation, preserves View targets, and serves the built Control console', async t => {
  const directory = await mkdtemp(join(tmpdir(), '9z-gateway-'))
  const cleanup: (() => Promise<unknown>)[] = [() => rm(directory, { force: true, recursive: true })]
  t.after(async () => {
    for (const close of cleanup.reverse()) await close()
  })
  const socket = join(directory, 'redis.sock')
  const password = randomUUID()
  const redis = spawn(
    'redis-server',
    ['--port', '0', '--unixsocket', socket, '--save', '', '--requirepass', password],
    {
      stdio: 'ignore',
    },
  )
  try {
    await once(redis, 'spawn')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    t.skip('redis-server is required for this runtime test')
    return
  }
  cleanup.push(async () => {
    if (redis.exitCode !== null) return
    const exited = once(redis, 'exit')
    redis.kill()
    await exited
  })
  for (let attempt = 0; attempt < 100; attempt++) {
    if (
      await access(socket).then(
        () => true,
        () => false,
      )
    )
      break
    await delay(20)
  }

  const registry = await RegistryServer.listen({ host, port: 0 })
  cleanup.push(() => registry.close())
  const configDirectory = join(directory, 'config')
  await mkdir(configDirectory)
  const config = {
    http: { port: 0, shutdownTimeoutMs: 75, uploadDirectory: join(directory, 'uploads') },
  }
  await writeFile(join(configDirectory, 'gateway.config.yaml'), JSON.stringify(config))
  await writeFile(join(configDirectory, 'redis.config.yaml'), JSON.stringify({ path: socket, password }))
  const center = await ConfigCenterServer.listen({
    directory: configDirectory,
    registry: registry.address,
    host,
    port: 0,
  })
  cleanup.push(() => center.close())

  const providerRegistry = await RegistryClient.connect(registry.address)
  cleanup.push(() => providerRegistry.close())
  const longNamespace = 'blog'.repeat(26)
  let received: ReturnType<typeof decodeViewRequest> | undefined
  let receivedHomMethod: string | undefined
  let internalCalls = 0
  const publicMethods: RpcMethod[] = [
    {
      name: 'view.stream-check',
      mode: RpcMode.ServerStream,
      async *handle({ data }) {
        received = decodeViewRequest(data)
        yield encodeJson({ status: 403 })
      },
    },
    {
      name: 'posts',
      mode: RpcMode.Unary,
      handle({ data }) {
        const { method, path, requestTarget } = decodeGatewayRequest(data)
        receivedHomMethod = method
        return encodeHomResponse({ status: 200, body: { path, requestTarget } })
      },
    },
    {
      name: 'abc.def.ghj',
      mode: RpcMode.Unary,
      handle({ data }) {
        const { path, kind, rawQuery } = decodeGatewayRequest(data)
        assert.equal(kind, 'hom')
        assert.equal(path, 'abc/def/ghj')
        assert.deepEqual(rawQuery.tag, ['a', 'b'])
        return encodeHomResponse({ status: 200, body: 'abc.def.ghj' })
      },
    },
    ...[
      'posts',
      'abc.def.ghj',
      'external-redirect',
      'public.posts',
      'local-redirect',
      'invalid-location-header',
      'invalid-view',
      'moderation.queue',
      'moderation.missing',
    ].map<RpcMethod>(name => ({
      name: `view.${name}`,
      mode: RpcMode.ServerStream,
      async *handle({ data }) {
        received = decodeViewRequest(data)
        if (name === 'moderation.missing') throw new RpcError('NOT_FOUND', 'No moderation item')
        if (name === 'abc.def.ghj') {
          assert.equal(received.path, 'abc/def/ghj')
          assert.deepEqual(received.rawQuery.tag, ['a', 'b'])
        }
        if (name === 'external-redirect') {
          yield encodeJson({
            status: 302,
            location: '//gateway.invalid/somewhere',
            headers: { 'set-cookie': ['one=1; Path=/'], 'cache-control': ['no-store'] },
          })
          return
        }
        if (name === 'local-redirect') {
          yield encodeJson({
            status: 307,
            location: '/blog/posts',
            headers: { 'set-cookie': ['one=1; Path=/', 'two=2; Path=/'], 'cache-control': ['no-store'] },
          })
          return
        }
        if (name === 'invalid-location-header') {
          yield encodeJson({ status: 307, location: '/blog/文章' })
          return
        }
        if (name === 'invalid-view') {
          yield encodeJson({ status: 400 })
          return
        }
        yield encodeJson({ status: name === 'posts' ? 404 : 403 })
      },
    })),
  ]
  const provider = await listenMicro({
    host,
    port: 0,
    registry: providerRegistry,
    services: ['blog', 'blog.v2', 'http', longNamespace],
    methods: [
      ...publicMethods,
      {
        name: publicHOMMethodsOperation,
        mode: RpcMode.Unary,
        handle: () => encodeJson(publicMethods.map(({ name }) => name)),
      },
      {
        name: 'internal-only',
        mode: RpcMode.Unary,
        handle() {
          internalCalls++
          return encodeJson('Internal RPC')
        },
      },
      {
        name: 'view.internal-only',
        mode: RpcMode.ServerStream,
        async *handle() {
          internalCalls++
          yield encodeJson({ status: 403 })
        },
      },
    ],
  })
  cleanup.push(() => provider.close())

  const first = await createGatewayApp(registry.address).start()
  const second = await createWebsiteGateway(registry.address).start()
  cleanup.push(() => Promise.all([first.stop(), second.stop()]))
  const peers = await providerRegistry.discovery.list({ service: 'gateway' })
  assert.equal(peers.length, 2)
  assert.ok(peers.every(peer => peer.host && peer.port > 0))
  const origin = `http://${host}:${second.ctx.http.address()?.port}`
  const initialHome = await fetch(origin)
  assert.equal(initialHome.status, 200, 'The homepage is ready as soon as Gateway starts')
  await initialHome.text()

  await t.test('calls the named page stream and keeps it off the data endpoint', async () => {
    assert.equal((await fetch(`${origin}/blog/stream-check`)).status, 403)
    assert.equal((await fetch(`${origin}/~/blog/stream-check`)).status, 404)
    assert.equal(received?.path, 'stream-check')
    assert.equal((await fetch(`${origin}/-/blog/view/stream-check`)).status, 404)
  })

  await t.test('uses a named data method and a separate named page method for the same path', async () => {
    const path = '/blog/abc/def/ghj?tag=a&tag=b'
    const view = await fetch(origin + path)
    assert.equal(view.status, 403)
    assert.equal(received?.requestTarget, path)
    const response = await fetch(`${origin}/-${path}`)
    assert.equal(response.status, 200)
    assert.match(await response.text(), /abc\.def\.ghj/u)
  })

  await t.test('only exposes RPCs published for HTTP', async () => {
    for (const prefix of ['', '/-']) {
      const response = await fetch(`${origin}${prefix}/blog/internal-only`)
      await response.text()
      assert.equal(response.status, 404, prefix || '/')
    }
    assert.equal(internalCalls, 0)
    const direct = await second.ctx.micro.request('blog', 'internal-only')
    assert.ok(direct.length)
    assert.equal(internalCalls, 1)
  })

  await t.test('serves Homepage HEAD without starting the renderer', async probe => {
    const sendToWorker = probe.mock.method(Worker.prototype, 'postMessage')
    const response = await fetch(origin, { method: 'HEAD' })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') ?? '', /^text\/html(?:;|$)/u)
    assert.equal(await response.text(), '')
    assert.equal(sendToWorker.mock.calls.filter(call => call.arguments[0]?.kind === 'render').length, 0)
  })

  const declaration = {
    namespace: 'blog',
    revision: 7,
    entries: [
      { id: 'posts', title: ' posts ', path: 'posts' },
      { id: 'root', title: 'Old root', path: '/' },
      { id: 'tab', title: 'Old tab', path: '?tab=a' },
      { id: 'anchor', title: 'Old anchor', path: '/#top' },
    ],
  }
  await registerFrontNavigation(first.ctx.micro, declaration)
  await registerFrontNavigation(second.ctx.micro, declaration)
  await assert.rejects(registerFrontNavigation(second.ctx.micro, { ...declaration, revision: 6 }))
  assert.deepEqual(await listFrontNavigation(second.ctx.micro), [declaration])
  await t.test('calls homepage navigation by its plain Micro name and keeps it off HTTP', async () => {
    assert.equal(frontNavigationListMethod, 'navigation.home.list')
    await assert.rejects(
      second.ctx.micro.request(frontNavigationService, frontNavigationListMethod, new Uint8Array([1])),
      { code: 'INVALID_ARGUMENT' },
    )
    for (const prefix of ['', '/-']) {
      const response = await fetch(`${origin}${prefix}/gateway/navigation/home/list`)
      assert.equal(response.status, 404, prefix || '/')
      await response.text()
    }
  })
  const home = await fetch(origin)
  const homeHtml = await home.text()
  assert.equal(home.status, 200, homeHtml.slice(0, 800))
  const homepageNavigation = await fetch(origin, { headers: { Accept: 'application/vnd.ainess.rsc-navigation.v1' } })
  assert.equal(homepageNavigation.status, 200)
  assert.match(await homepageNavigation.text(), /"id":"home-navigation"/u)
  const viewport = /<meta\b[^>]*\bname="viewport"[^>]*\bcontent="width=device-width, initial-scale=1"[^>]*>/u
  assert.match(homeHtml, viewport)
  const postsLink = homeHtml.match(/<a\b[^>]*\bhref="\/blog\/posts"[^>]*>/u)?.[0] ?? ''
  assert.match(postsLink, /data-slot="button-link"/u)
  assert.doesNotMatch(postsLink, /role="button"/u)
  assert.doesNotMatch(homeHtml, /href="\/blog\/[?#"]/u)
  assert.match(homeHtml, /<link\b[^>]*href="\/-\/rsc\/client\/home\.css"/u)
  const homeStyle = await fetch(`${origin}/-/rsc/client/home.css`)
  assert.equal(homeStyle.status, 200)
  assert.match(homeStyle.headers.get('content-type') ?? '', /^text\/css(?:;|$)/u)
  assert.match(await homeStyle.text(), /data-ui-theme/u)

  const target = '/blog/posts?tag=x&tag=y'
  const page = await fetch(origin + target)
  assert.equal(page.status, 404)
  assert.equal(received?.requestTarget, target)
  assert.equal(received?.path, 'posts')
  assert.deepEqual(received?.rawQuery.tag, ['x', 'y'])

  for (const requestTarget of ['/blog//', '/blog/semicolon;data%3b', '/blog/opaque/%FF/%ZZ/%', '/blog/public.posts']) {
    assert.equal((await fetch(origin + requestTarget)).status, 404)
    assert.equal(received?.requestTarget, target)
  }
  assert.equal((await fetch(`${origin}/-/unknown`)).status, 404)
  assert.equal(received?.requestTarget, target)

  const lastView = received
  for (const requestTarget of ['/blog', '/blog/', '/control', '/control/']) {
    assert.equal((await fetch(origin + requestTarget)).status, 404, requestTarget)
  }
  assert.equal(received, lastView)

  const httpNamespace = await fetch(`${origin}/http/posts`)
  assert.equal(httpNamespace.status, 404)
  assert.equal(received?.namespace, 'http')
  assert.equal(received?.path, 'posts')

  const entryScript = await fetch(`${origin}/-/rsc/client/entry.mjs`)
  assert.equal(entryScript.status, 200)
  await entryScript.arrayBuffer()

  await t.test('forwards HEAD unchanged to the page handler', async () => {
    const requestTarget = '/blog/public/posts?tag=one&tag=two'
    const response = await fetch(origin + requestTarget, { method: 'HEAD' })
    assert.equal(response.status, 403)
    assert.equal(await response.text(), '')
    assert.equal(received?.requestTarget, requestTarget)
    assert.equal(received?.method, 'HEAD')
  })

  await t.test('forwards HEAD unchanged to HOM', async () => {
    const response = await fetch(`${origin}/-/blog/posts`, { method: 'HEAD' })
    assert.equal(response.status, 200)
    assert.equal(await response.text(), '')
    assert.equal(receivedHomMethod, 'HEAD')
  })

  await t.test('rejects an oversized View envelope before calling Micro', async () => {
    // Each distinct key has HTTP query separators but expands into an array in the RPC envelope.
    const alphabet = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~')
    const keys = alphabet.flatMap(first => alphabet.map(second => first + second))
    keys.push(...keys.slice(0, 5000 - keys.length).map(key => `${key}a`))
    const path = 'posts'
    const requestTarget = `/blog/${path}?${keys.join('&')}`
    assert.ok(Buffer.byteLength(requestTarget) + 512 < maxHeaderSize)
    const envelope = encodeViewRequest({
      namespace: 'blog',
      method: 'GET',
      path,
      requestTarget,
      rawQuery: Object.fromEntries(keys.map(key => [key, ['']])),
      headers: {},
      requestId: 'capacity-check',
    })
    assert.ok(envelope.byteLength > rpcPayloadLimit(`view.${path}`))

    const previous = received
    const response = await fetch(origin + requestTarget)
    await response.text()
    assert.equal(received, previous)
    assert.equal(response.status, 413)
  })

  await t.test('rejects a page path beyond the prefixed RPC method limit', async () => {
    const response = await fetch(`${origin}/blog/${'a'.repeat(251)}`)
    assert.equal(response.status, 404)
  })

  const rawHOMTarget = '/-/blog/opaque/%2f/%FF/%ZZ/%?flag=%FF'
  const rawHOM = await fetch(origin + rawHOMTarget)
  assert.equal(rawHOM.status, 404)

  const longTarget = `/-/${longNamespace}/posts`
  const longRoute = await fetch(origin + longTarget)
  assert.equal(longRoute.status, 200)
  assert.deepEqual(await longRoute.json(), { path: 'posts', requestTarget: longTarget })
  assert.equal((await fetch(`${origin}/-/%62log/posts`)).status, 400)

  const external = await fetch(`${origin}/blog/external-redirect`, { redirect: 'manual' })
  assert.equal(external.status, 502)
  assert.equal(external.headers.get('location'), null)
  assert.deepEqual(external.headers.getSetCookie(), [])
  assert.equal(external.headers.get('cache-control'), null)
  const local = await fetch(`${origin}/blog/local-redirect`, { redirect: 'manual' })
  assert.equal(local.status, 307)
  assert.equal(local.headers.get('location'), '/blog/posts')
  assert.deepEqual(local.headers.getSetCookie(), ['one=1; Path=/', 'two=2; Path=/'])
  assert.equal(local.headers.get('cache-control'), 'no-store')
  const malformed = await fetch(`${origin}/blog/invalid-location-header`, { redirect: 'manual' })
  assert.equal(malformed.status, 502)
  assert.equal(malformed.headers.get('location'), null)
  const invalid = await fetch(`${origin}/blog/invalid-view`, { redirect: 'manual' })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.headers.get('location'), null)

  await registerFrontNavigation(first.ctx.micro, { ...declaration, revision: 8, entries: [] })
  await assert.rejects(registerFrontNavigation(second.ctx.micro, declaration))
  assert.deepEqual(await listFrontNavigation(first.ctx.micro), [{ ...declaration, revision: 8, entries: [] }])
  await registerFrontNavigation(first.ctx.micro, {
    namespace: '-',
    revision: 1,
    entries: [{ id: 'reserved', title: 'Reserved route', path: 'overview' }],
  })
  const homeWithReservedNamespace = await fetch(origin)
  assert.equal(homeWithReservedNamespace.status, 200)
  assert.doesNotMatch(await homeWithReservedNamespace.text(), /href="\/-\/overview"/u)

  await t.test('publishes, retries and rejects stale revisions with Redis numeric strings', async probe => {
    for (const { ctx } of [first, second]) {
      const redis = ctx.ioredis
      const evaluate = redis.eval
      const mapNumericReply = (async (...args: unknown[]) => {
        const reply: unknown = await Reflect.apply(evaluate, redis, args)
        return typeof reply === 'number' ? String(reply) : reply
      }) as typeof evaluate
      probe.mock.method(redis, 'eval', mapNumericReply)
    }
    const snapshot = {
      namespace: 'numeric-redis-reply',
      revision: 2,
      entries: [{ id: 'entry', title: 'Numeric Redis reply', path: 'posts' }],
    }
    await registerFrontNavigation(first.ctx.micro, snapshot)
    await registerFrontNavigation(second.ctx.micro, snapshot)
    await assert.rejects(registerFrontNavigation(first.ctx.micro, { ...snapshot, revision: 1 }), {
      code: 'INVALID_ARGUMENT',
    })
    const snapshots = await listFrontNavigation(second.ctx.micro)
    assert.deepEqual(
      snapshots.find(item => item.namespace === snapshot.namespace),
      snapshot,
    )
  })

  const adminUserId = randomUUID()
  let role = true
  const authorization = await listenMicro({
    host,
    port: 0,
    registry: providerRegistry,
    services: ['auth-center'],
    methods: [
      createRscRpcMethod({
        async render() {
          return {
            flight: (async function* () {
              yield new TextEncoder().encode('0:"首页服务区块"\n')
            })(),
            async close() {},
          }
        },
      }),
      {
        name: 'authorization.web',
        mode: RpcMode.Unary,
        handle({ data }) {
          const command = JSON.parse(Buffer.from(data).toString())
          assert.equal(command.action, 'identity')
          const value = command.input.cookie === 'test=session' ? { userId: adminUserId, authTime: 1 } : null
          return encodeJson({ ok: true, value })
        },
      },
    ],
  })
  cleanup.push(() => authorization.close())
  const users = await listenMicro({
    host,
    port: 0,
    registry: providerRegistry,
    services: ['user-center'],
    methods: [
      {
        name: 'users.admin-status',
        mode: RpcMode.Unary,
        handle({ data }) {
          assert.deepEqual(JSON.parse(Buffer.from(data).toString()), { userId: adminUserId })
          return encodeJson(role)
        },
      },
    ],
  })
  cleanup.push(() => users.close())

  const admin = spawn(
    process.execPath,
    [
      '--conditions=react-server',
      '--input-type=module',
      '--eval',
      `
        const { createAdminApp } = await import(process.argv[1])
        const running = await createAdminApp({ host: process.argv[2], port: Number(process.argv[3]) }).start()
        process.once('SIGTERM', () => running.stop())
      `,
      import.meta.resolve('@9z/admin-server'),
      host,
      String(registry.address.port),
    ],
    { env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'ignore', 'pipe'] },
  )
  let adminErrors = ''
  admin.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    adminErrors += chunk
  })
  await once(admin, 'spawn')
  cleanup.push(async () => {
    if (admin.exitCode !== null || admin.signalCode !== null) return
    const exited = once(admin, 'exit')
    admin.kill()
    await exited
  })

  const overviewPath = '/control/overview'
  const adminHeaders = { cookie: 'test=session' }
  const deadline = Date.now() + 5_000
  let published = false
  while (!published && Date.now() < deadline && admin.exitCode === null && admin.signalCode === null) {
    const navigation = await listFrontNavigation(second.ctx.micro)
    published = navigation.some(snapshot => snapshot.namespace === 'control' && snapshot.entries.length > 0)
    if (!published) await delay(25)
  }
  assert.ok(published, `Admin did not publish its homepage link.\n${adminErrors}`)

  const homeWithControl = await fetch(origin)
  assert.equal(homeWithControl.status, 200)
  assert.match(await homeWithControl.text(), /href="\/control\/overview"/u)

  await t.test('composes a published RSC fragment and renders only the selected slot on refresh', async probe => {
    const mount = (await readRscMounts()).find(build => build.service === 'auth-center')
    assert.ok(mount)
    const { manifest } = await openRscArtifact(mount.directory)
    const snapshot = {
      namespace: 'auth-center',
      revision: 1,
      entries: [
        {
          id: 'fragment',
          title: '首页区块',
          rsc: { moduleId: manifest.moduleId, buildId: manifest.buildId, entryId: manifest.entries[0] },
        },
      ],
    }
    await registerFrontNavigation(second.ctx.micro, snapshot)
    try {
      const response = await fetch(origin)
      assert.equal(response.status, 200)
      const body = await response.text()
      assert.match(body, /id="home-navigation"/u)
      assert.match(body, /首页服务区块/u)

      const sendToWorker = probe.mock.method(Worker.prototype, 'postMessage')
      const refresh = await fetch(origin, {
        headers: { Accept: 'application/vnd.ainess.rsc-navigation.v1', 'x-ainess-rsc-slot': '1' },
      })
      assert.equal(refresh.status, 200)
      assert.match(await refresh.text(), /首页服务区块/u)
      assert.equal(sendToWorker.mock.calls.filter(call => call.arguments[0]?.kind === 'render').length, 0)
    } finally {
      await registerFrontNavigation(second.ctx.micro, { ...snapshot, revision: 2, entries: [] })
    }
  })

  const anonymous = await fetch(origin + overviewPath, { redirect: 'manual' })
  assert.equal(anonymous.status, 302)
  assert.match(anonymous.headers.get('location') ?? '', /^\/auth-center\/start\?/u)
  role = false
  assert.equal((await fetch(origin + overviewPath, { headers: adminHeaders })).status, 403)
  role = true
  const overviewHead = await fetch(origin + overviewPath, { headers: adminHeaders, method: 'HEAD' })
  assert.equal(overviewHead.status, 200)
  assert.match(overviewHead.headers.get('content-type') ?? '', /^text\/html(?:;|$)/u)
  assert.equal(await overviewHead.text(), '')

  const overview = await fetch(origin + overviewPath, { headers: adminHeaders })
  const overviewHtml = await overview.text()
  assert.equal(overview.status, 200, `${overviewHtml}\n${adminErrors}`)
  assert.match(overviewHtml, viewport)
  assert.match(overviewHtml, /<title>后台管理<\/title>/u)
  assert.match(overviewHtml, /data-site-layout="control"/u)
  assert.match(overviewHtml, /<h1\b[^>]*>控制台<\/h1>/u)
  assert.match(overviewHtml, /<aside\b[^>]*\bdata-slot="sidebar"/u)
  assert.match(overviewHtml, /data-slot="sidebar-header"/u)
  assert.match(overviewHtml, /data-slot="sidebar-content"/u)
  assert.match(overviewHtml, /data-slot="sidebar-footer"/u)
  assert.match(overviewHtml, /href="\/user-center\/login"/u)
  assert.match(overviewHtml, />账号与资料<\//u)
  assert.match(overviewHtml, /data-slot="sidebar-rail"/u)
  assert.match(overviewHtml, /<button\b[^>]*\bdata-slot="sidebar-trigger"/u)
  assert.match(overviewHtml, /<[^>]+\bdata-slot="breadcrumb-page"[^>]*>总览<\//u)
  assert.match(overviewHtml, /<main\b[^>]*><\/main>/u)
  assert.match(overviewHtml, /<link\b[^>]*\bdata-ainess-rsc-style\b[^>]*\bhref="\/-\/rsc\/assets\/control\//u)
  const clientEntry = '/-/rsc/client/entry.mjs?layout=control'
  assert.ok(overviewHtml.includes(`<script type="module" src="${clientEntry}"`))
  const browser = await fetch(origin + clientEntry)
  assert.equal(browser.status, 200)
  assert.match(await browser.text(), /data-site-layout/u)

  const navigationMediaType = 'application/vnd.ainess.rsc-navigation.v1'
  const flight = await fetch(origin + overviewPath, { headers: { ...adminHeaders, Accept: navigationMediaType } })
  assert.equal(flight.status, 200)
  assert.equal(flight.headers.get('content-type')?.split(';')[0], navigationMediaType)
  const navigation = await flight.text()
  assert.ok(navigation.includes(`"clientEntry":"${clientEntry}"`))
  assert.match(navigation, /"overview":"\/control\/overview"/u)

  await t.test('uses the owning service route for a registered Admin link', async () => {
    const path = 'moderation/queue'
    await registerAdminNavigation(second.ctx.micro, {
      namespace: 'blog',
      revision: 1,
      entries: [
        { id: 'queue', title: 'Queue', path, group: '内容' },
        { id: 'recent', title: 'Recent', path: 'moderation/recent', group: '内容' },
        { id: 'projects', title: 'Playground', path: 'playground', group: '站点', order: 1 },
      ],
    })
    try {
      const overview = await fetch(origin + overviewPath, { headers: adminHeaders })
      const html = await overview.text()
      assert.match(html, /data-slot="collapsible-trigger"/u)
      assert.match(html, />内容<\//u)
      assert.match(html, /href="\/blog\/moderation\/queue"/u)
      assert.match(html, /data-slot="sidebar-menu-sub"/u)
      assert.match(html, /\bdata-slot="sidebar-group-label"[^>]*>站点<\//u)
      assert.match(html, /href="\/blog\/playground"/u)
      const response = await fetch(`${origin}/blog/${path}?tag=a&tag=b`)
      assert.equal(response.status, 403)
      assert.deepEqual(received?.rawQuery.tag, ['a', 'b'])
      const old = await fetch(`${origin}/control/blog/${path}`)
      assert.equal(old.status, 404)
      await old.text()
    } finally {
      await registerAdminNavigation(second.ctx.micro, { namespace: 'blog', revision: 2, entries: [] })
    }
  })

  await t.test('pairs a named View route with its configured browser layout entry', async () => {
    const clientEntry = '/custom-client.mjs'
    const configured = await createGatewayApp(registry.address, {
      views: [
        {
          namespace: 'control',
          layout: {
            clientEntry,
            directPaths: ['overview'],
            render: views => createElement('section', { 'data-layout': 'fixture' }, ...views),
          },
        },
      ],
    }).start()
    try {
      const configuredOrigin = `http://${host}:${configured.ctx.http.address()?.port}`
      for (const path of ['missing', 'not-published']) {
        const missing = await fetch(`${configuredOrigin}/blog/moderation/${path}`)
        assert.equal(missing.status, 404)
        await missing.text()
      }
      const direct = await fetch(configuredOrigin + overviewPath, { headers: adminHeaders })
      assert.equal(direct.status, 200)
      const html = await direct.text()
      assert.match(html, /<title>后台管理<\/title>/u)
      assert.match(html, /data-layout="fixture"/u)
      assert.ok(html.includes(`<script type="module" src="${clientEntry}"`))
    } finally {
      await configured.stop()
    }
  })

  await t.test('routes a dotted Registry namespace directly', async () => {
    const response = await fetch(`${origin}/blog.v2/moderation/queue`)
    assert.equal(response.status, 403)
    assert.equal(received?.namespace, 'blog.v2')
    assert.equal(received?.path, 'moderation/queue')
  })

  await t.test('a JSON-valid title can be followed by a navigation withdrawal', async () => {
    const snapshot = {
      namespace: 'lone-surrogate',
      revision: 1,
      entries: [{ id: 'entry', title: '\ud800', path: 'posts' }],
    }
    await registerFrontNavigation(first.ctx.micro, snapshot)
    const withdrawal = { ...snapshot, revision: 2, entries: [] }
    await registerFrontNavigation(second.ctx.micro, withdrawal)
    const snapshots = await listFrontNavigation(first.ctx.micro)
    assert.deepEqual(
      snapshots.find(item => item.namespace === snapshot.namespace),
      withdrawal,
    )
  })

  const snapshots = await listFrontNavigation(second.ctx.micro)
  const limit = rpcPayloadLimit()
  const large = {
    namespace: 'capacity-a',
    revision: 1,
    entries: [{ id: 'entry', title: 'a'.repeat(Math.floor(limit / 2)), path: 'posts' }],
  }
  const boundary = {
    namespace: 'capacity-b',
    revision: 1,
    entries: [{ id: 'entry', title: 'b', path: 'posts' }],
  }
  boundary.entries[0].title += 'b'.repeat(limit - encodeJson([...snapshots, large, boundary]).byteLength)
  await registerFrontNavigation(first.ctx.micro, large)
  await registerFrontNavigation(second.ctx.micro, boundary)
  const full = await second.ctx.micro.request(frontNavigationService, frontNavigationListMethod)
  assert.equal(full.byteLength, limit)

  const entry = boundary.entries[0]
  await registerFrontNavigation(first.ctx.micro, {
    ...boundary,
    revision: 2,
    entries: [{ ...entry, title: `${entry.title}b` }],
  })
  await assert.rejects(listFrontNavigation(second.ctx.micro), { code: 'RESOURCE_EXHAUSTED' })

  await t.test('shutdown drains a homepage whose Redis read is pending', { timeout: 5000 }, async () => {
    const redis = second.ctx.ioredis
    const evaluate = redis.eval
    let reading = false
    redis.eval = ((...args: unknown[]) => {
      const pending = Reflect.apply(evaluate, redis, args)
      reading = true
      return pending
    }) as typeof evaluate
    try {
      assert.equal(await first.ctx.ioredis.call('CLIENT', 'PAUSE', '2000'), 'OK')
      const disconnected = fetch(origin, { signal: AbortSignal.timeout(4000) }).then(
        response => response.body?.cancel().then(() => false),
        () => true,
      )
      for (let attempt = 0; !reading && attempt < 40; attempt++) await delay(10)
      assert.ok(reading, 'Gateway started its Redis read before shutdown')

      const stopping = second.stop()
      assert.equal(await disconnected, true)
      const outcome = await Promise.race([stopping.then(() => 'stopped'), delay(700, 'waiting', { ref: false })])
      assert.equal(outcome, 'stopped')
    } finally {
      redis.eval = evaluate
    }
  })
})
