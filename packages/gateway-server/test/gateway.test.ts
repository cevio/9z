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
import { registerAdminNavigation } from '@9z/admin-shared'
import {
  decodeHomRequest,
  decodeViewRequest,
  encodeHomResponse,
  encodeJson,
  encodeViewRequest,
  encodeViewResolution,
  frontNavigationListMethod,
  frontNavigationService,
  listFrontNavigation,
  registerFrontNavigation,
} from '@9z/gateway-shared'
import { ConfigCenterServer } from '@ainess/config-center-server'
import type {} from '@ainess/ioredis'
import { listenMicro } from '@ainess/micro'
import { RegistryClient } from '@ainess/registry-client'
import { RegistryServer } from '@ainess/registry-server'
import { type RpcMethod, RpcMode, rpcPayloadLimit } from '@ainess/rpc'
import { createGatewayApp } from '../dist/app.js'
import { rscMountSchema } from '../dist/views/rsc-mounts.js'

const host = '127.0.0.1'

test('Gateway file Controllers declare separate namespace and paths parameters', async () => {
  for (const prefix of ['', '-/', '~/', '-/api/', '-/upload/']) {
    await access(new URL(`../dist/controllers/${prefix}[namespace]/[...paths].controller.js`, import.meta.url))
  }
})

test('RSC mount directories stay inside the published rsc directory', () => {
  for (const directory of ['rsc/build-1', 'rsc/control/build-1']) {
    assert.deepEqual(rscMountSchema.parse({ service: 'control', directory }), { service: 'control', directory })
  }
  for (const directory of ['../shared-artifact', 'rsc/../outside', 'rsc/']) {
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
  const provider = await listenMicro({
    host,
    port: 0,
    registry: providerRegistry,
    services: ['blog', 'blog.v2', 'http', longNamespace],
    methods: [
      {
        name: 'posts',
        mode: RpcMode.Unary,
        handle({ data }) {
          const { method, path, requestTarget } = decodeHomRequest(data)
          if (!requestTarget.startsWith('/-/')) {
            received = decodeViewRequest(data)
            return encodeViewResolution({ status: 404 })
          }
          receivedHomMethod = method
          return encodeHomResponse({ status: 200, body: { path, requestTarget } })
        },
      },
      {
        name: 'abc.def.ghj',
        mode: RpcMode.Unary,
        handle({ data }) {
          const { path, requestTarget, rawQuery } = decodeHomRequest(data)
          assert.equal(path, 'abc/def/ghj')
          assert.deepEqual(rawQuery.tag, ['a', 'b'])
          if (requestTarget.startsWith('/-/')) return encodeHomResponse({ status: 200, body: 'abc.def.ghj' })
          return encodeViewResolution({ status: 200, slots: [], title: 'abc.def.ghj' })
        },
      },
      ...[
        'external-redirect',
        'public.posts',
        'local-redirect',
        'invalid-location-header',
        'invalid-view',
      ].map<RpcMethod>(name => ({
        name,
        mode: RpcMode.Unary,
        handle({ data }) {
          received = decodeViewRequest(data)
          if (received.path === 'external-redirect') {
            return encodeViewResolution({
              status: 302,
              location: '//gateway.invalid/somewhere',
              headers: { 'set-cookie': ['one=1; Path=/'], 'cache-control': ['no-store'] },
            })
          }
          if (received.path === 'public/posts') {
            return encodeViewResolution({ status: 200, slots: [], title: 'Public Blog' })
          }
          if (received.path === 'local-redirect') {
            return encodeViewResolution({
              status: 307,
              location: '/blog/posts',
              headers: { 'set-cookie': ['one=1; Path=/', 'two=2; Path=/'], 'cache-control': ['no-store'] },
            })
          }
          if (received.path === 'invalid-location-header') {
            return encodeViewResolution({ status: 307, location: '/blog/文章' })
          }
          if (received.path === 'invalid-view') return encodeViewResolution({ status: 400 })
          return encodeViewResolution({ status: 404 })
        },
      })),
      {
        name: 'moderation.queue',
        mode: RpcMode.Unary,
        handle({ data }) {
          received = decodeViewRequest(data)
          return encodeViewResolution({ status: 200, slots: [], title: 'Moderation queue' })
        },
      },
      {
        name: 'moderation.moved',
        mode: RpcMode.Unary,
        handle({ data }) {
          const { rawQuery } = decodeViewRequest(data)
          const location = rawQuery.outside ? '/control/other/queue' : '/control/blog/moderation/queue?tag=a&tag=b'
          return encodeViewResolution({ status: 307, location })
        },
      },
    ],
  })
  cleanup.push(() => provider.close())

  const first = await createGatewayApp(registry.address).start()
  const second = await createGatewayApp(registry.address).start()
  cleanup.push(() => Promise.all([first.stop(), second.stop()]))
  const peers = await providerRegistry.discovery.list({ service: 'gateway' })
  assert.equal(peers.length, 2)
  assert.ok(peers.every(peer => peer.host && peer.port > 0))
  const origin = `http://${host}:${second.ctx.http.address()?.port}`
  const initialHome = await fetch(origin)
  assert.equal(initialHome.status, 200, 'The homepage is ready as soon as Gateway starts')
  await initialHome.text()

  await t.test('uses the same named RPC for ordinary, /-, and /~ paths', async () => {
    for (const prefix of ['', '/-', '/~']) {
      const target = `${prefix}/blog/abc/def/ghj?tag=a&tag=b`
      const response = await fetch(origin + target)
      assert.equal(response.status, 200, target)
      const body = await response.text()
      assert.match(body, /abc\.def\.ghj/u)
    }
  })

  await t.test('serves Homepage HEAD with HTML metadata and no body', async () => {
    const response = await fetch(origin, { method: 'HEAD' })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') ?? '', /^text\/html(?:;|$)/u)
    assert.equal(await response.text(), '')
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
  await t.test('navigation listing rejects a request body', async () => {
    await assert.rejects(
      second.ctx.micro.request(frontNavigationService, frontNavigationListMethod, new Uint8Array([1])),
      { code: 'INVALID_ARGUMENT' },
    )
  })
  const home = await fetch(origin)
  const homeHtml = await home.text()
  assert.equal(home.status, 200, homeHtml.slice(0, 800))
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

  const publicPage = await fetch(`${origin}/blog/public/posts`)
  assert.equal(publicPage.status, 200)
  const publicHtml = await publicPage.text()
  assert.match(publicHtml, /<title>Public Blog<\/title>/)
  assert.match(publicHtml, viewport)
  assert.equal((await fetch(`${origin}/-/rsc/client/entry.mjs`)).status, 200)

  await t.test('serves namespaced HEAD and forwards its original method to View', async () => {
    const requestTarget = '/blog/public/posts?tag=one&tag=two'
    const response = await fetch(origin + requestTarget, { method: 'HEAD' })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') ?? '', /^text\/html(?:;|$)/u)
    assert.equal(await response.text(), '')
    assert.equal(received?.requestTarget, requestTarget)
    assert.equal(received?.method, 'HEAD')
  })

  await t.test('forwards HEAD unchanged to HOM', async () => {
    const response = await fetch(`${origin}/-/api/blog/posts`, { method: 'HEAD' })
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
    assert.ok(envelope.byteLength > rpcPayloadLimit(path))

    const previous = received
    const response = await fetch(origin + requestTarget)
    await response.text()
    assert.equal(received, previous)
    assert.equal(response.status, 413)
  })

  const rawHOMTarget = '/-/api/blog/opaque/%2f/%FF/%ZZ/%?flag=%FF'
  const rawHOM = await fetch(origin + rawHOMTarget)
  assert.equal(rawHOM.status, 404)

  const longTarget = `/-/api/${longNamespace}/posts`
  const longRoute = await fetch(origin + longTarget)
  assert.equal(longRoute.status, 200)
  assert.deepEqual(await longRoute.json(), { path: 'posts', requestTarget: longTarget })
  assert.equal((await fetch(`${origin}/-/api/%62log/posts`)).status, 400)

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
      new URL('../../admin-server/dist/app.js', import.meta.url).href,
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

  const overview = await fetch(origin + overviewPath)
  const overviewHtml = await overview.text()
  assert.equal(overview.status, 200, `${overviewHtml}\n${adminErrors}`)
  assert.match(overviewHtml, /<title>后台管理<\/title>/u)
  assert.match(overviewHtml, /<h1\b[^>]*>控制台<\/h1>/u)
  assert.match(overviewHtml, /<link\b[^>]*\bdata-ainess-rsc-style\b[^>]*\bhref="\/-\/rsc\/assets\/control\//u)

  const navigationMediaType = 'application/vnd.ainess.rsc-navigation.v1'
  const flight = await fetch(origin + overviewPath, { headers: { Accept: navigationMediaType } })
  assert.equal(flight.status, 200)
  assert.equal(flight.headers.get('content-type')?.split(';')[0], navigationMediaType)
  assert.match(await flight.text(), /控制台/u)

  await t.test('delegates a registered Admin link directly to the owning RPC and keeps its shell', async () => {
    const path = '/control/blog/moderation/queue?tag=a&tag=b'
    assert.equal((await fetch(origin + path)).status, 404)
    const snapshot = {
      namespace: 'blog',
      revision: 1,
      entries: [{ id: 'queue', title: 'Queue', path: 'moderation/queue' }],
    }
    await registerAdminNavigation(second.ctx.micro, snapshot)
    const response = await fetch(origin + path)
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.match(html, /<title>Moderation queue<\/title>/u)
    assert.match(html, /控制台/u)
    assert.equal(received?.namespace, 'blog')
    assert.equal(received?.requestTarget, path)
    assert.deepEqual(received?.rawQuery.tag, ['a', 'b'])
    const redirectPath = `${origin}/control/blog/moderation/moved`
    const redirect = await fetch(redirectPath, { redirect: 'manual' })
    assert.equal(redirect.status, 307)
    assert.equal(redirect.headers.get('location'), '/control/blog/moderation/queue?tag=a&tag=b')
    assert.equal((await fetch(`${redirectPath}?outside=1`, { redirect: 'manual' })).status, 502)
    await registerAdminNavigation(second.ctx.micro, { ...snapshot, revision: 2, entries: [] })
    assert.equal((await fetch(origin + path)).status, 404)
  })

  await t.test('delegates an Admin link with a dotted Registry service name', async () => {
    const namespace = 'blog.v2'
    const path = 'moderation/queue'
    const link = `/control/${namespace}/${path}`
    assert.equal((await fetch(origin + link)).status, 404)
    await registerAdminNavigation(second.ctx.micro, {
      namespace,
      revision: 1,
      entries: [{ id: 'queue', title: 'Queue', path }],
    })
    const response = await fetch(origin + link)
    assert.equal(response.status, 200)
    assert.match(await response.text(), /控制台/u)
    assert.equal(received?.namespace, namespace)
    assert.equal(received?.path, path)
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
