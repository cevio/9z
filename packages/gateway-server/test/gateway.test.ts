import { siteDefaults } from '@9z/home-shared/site'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { access, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { get as httpGet, maxHeaderSize } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { createHomeApp } from '@9z/home-server'
import {
  homeService,
  frontNavigationListMethod,
  getHomeLayout,
  listFrontNavigation,
  registerFrontNavigation,
  homeResolveMethod,
} from '@9z/home-shared'
import pg from 'pg'
import { registerAdminNavigation } from '@9z/admin-shared'
import {
  decodeGatewayRequest,
  decodeViewRequest,
  encodeHomResponse,
  encodeJson,
  encodeViewRequest,
  publicHOMMethodsOperation,
  scopedPageMethod,
  type ViewTarget,
} from '@9z/gateway-shared'
import { rscArtifactMethods } from '@9z/rsc-shared/artifacts'
import { loadPublishedRscBuild } from '@9z/rsc-shared'
import { ConfigCenterServer } from '@ainess/config-center-server'
import { listenMicro } from '@ainess/micro'
import { RegistryClient } from '@ainess/registry-client'
import { RegistryServer } from '@ainess/registry-server'
import { RpcError, type RpcMethod, RpcMode, rpcPayloadLimit } from '@ainess/rpc'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { createRscRpcMethod } from '@ainess/rsc/micro'
import { startRscArtifactWorker } from '@ainess/rsc/worker'
import { buildRscModule } from '@ainess/rsc-build'
import { chromium, type Locator } from 'playwright-core'
import { createElement } from 'react'
import { createGatewayApp } from '../dist/app.js'
import type {} from '../dist/views/rsc-host.js'

const host = '127.0.0.1'

async function expectNativeError(response: Response, status: number) {
  assert.equal(response.status, status)
  assert.match(response.headers.get('content-type') ?? '', /^text\/plain(?:;|$)/u)
  assert.doesNotMatch(await response.text(), /data-page-error/u)
}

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

const databaseUrl = process.env.HOME_PG_TEST_URL
test('Gateway preserves View targets and integrates with Home and Control', async t => {
  const directory = await mkdtemp(join(tmpdir(), '9z-gateway-'))
  const cleanup: (() => Promise<unknown>)[] = [() => rm(directory, { force: true, recursive: true })]
  t.after(async () => {
    for (const close of cleanup.reverse()) await close()
  })
  const registry = await RegistryServer.listen({ host, port: 0 })
  cleanup.push(() => registry.close())
  const configDirectory = join(directory, 'config')
  const cache = (home: string) => join(directory, home, '.registry/cache/personal-website/rsc')
  const startGateway = async (name: string, options?: Parameters<typeof createGatewayApp>[1]) => {
    const saved = process.env.HOME
    process.env.HOME = join(directory, name)
    try {
      return await createGatewayApp(registry.address, options).start()
    } finally {
      if (saved === undefined) delete process.env.HOME
      else process.env.HOME = saved
    }
  }
  await mkdir(configDirectory)
  const config = {
    mcp: { origin: `http://${host}` },
    http: { port: 0, shutdownTimeoutMs: 75, uploadDirectory: join(directory, 'uploads') },
  }
  await writeFile(join(configDirectory, 'gateway.config.yaml'), JSON.stringify(config))
  if (databaseUrl) {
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
      throw new Error('redis-server is required for Home integration', { cause: error })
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

    await writeFile(join(configDirectory, 'redis.config.yaml'), JSON.stringify({ path: socket, password }))
    const schema = `gateway_${randomUUID().replaceAll('-', '')}`
    const db = new pg.Client({ connectionString: databaseUrl })
    await db.connect()
    cleanup.push(() => db.end())
    await db.query(`CREATE SCHEMA "${schema}"`)
    cleanup.push(() => db.query(`DROP SCHEMA "${schema}" CASCADE`))
    await writeFile(
      join(configDirectory, 'typeorm.config.yaml'),
      JSON.stringify({ url: databaseUrl, schema, synchronize: true }),
    )
  }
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

  // A cache may have unrelated packages higher up in the filesystem than Gateway itself.
  const unrelatedReact = join(directory, 'node_modules/react')
  await mkdir(unrelatedReact, { recursive: true })
  await writeFile(join(unrelatedReact, 'index.js'), "throw new Error('SSR resolved another React runtime')")
  const first = await startGateway('one')
  const second = await startGateway('two')
  cleanup.push(() => Promise.all([first.stop(), second.stop()]))
  const peers = await providerRegistry.discovery.list({ service: 'gateway' })
  assert.equal(peers.length, 2)
  assert.ok(peers.every(peer => peer.host && peer.port > 0))
  const origin = `http://${host}:${second.ctx.http.address()?.port}`
  await t.test('MCP and HOM reject ambiguous Authorization before forwarding credentials', async () => {
    for (const path of ['/mcp', '/-/blog/posts']) {
      for (const headers of [
        ['Authorization', 'Bearer one', 'Authorization', 'Bearer two'],
        ['Authorization', 'Bearer one', 'Connection', 'keep-alive, AuThOrIzAtIoN'],
      ]) {
        const status = await new Promise<number | undefined>((resolve, reject) => {
          httpGet(origin + path, { headers: ['Host', host, ...headers], agent: false }, response => {
            response.resume()
            resolve(response.statusCode)
          }).once('error', reject)
        })
        assert.equal(status, 400, path)
      }
    }
  })
  await expectNativeError(await fetch(origin), 503)
  assert.equal((await fetch(`${origin}/blog/stream-check`)).status, 403)
  await assert.rejects(access(join(cache('one'), 'release-pages')), { code: 'ENOENT' })

  await t.test('serves a new page provider and an upgraded build without restarting Gateway', async probe => {
    const moduleId = 'release-pages'
    const pagePath = `/${moduleId}/overview`
    const assets = `/-/rsc/assets/${moduleId}`
    const firstOrigin = `http://${host}:${first.ctx.http.address()?.port}`
    const source = join(directory, 'release-page-source')
    await mkdir(source)
    await symlink(fileURLToPath(new URL('../node_modules', import.meta.url)), join(source, 'node_modules'), 'junction')
    await writeFile(join(source, 'page.jsx'), "import Card from './card.jsx'; export default () => <Card />")

    async function publish(buildId: string) {
      await writeFile(
        join(source, 'card.jsx'),
        `'use client'; import './card.css'; export default () => <h1>Release ${buildId}</h1>`,
      )
      await writeFile(join(source, 'card.css'), `h1 { --release: ${buildId}; }\n`)
      const outputDir = join(source, 'dist', moduleId, buildId)
      const manifest = await buildRscModule({
        root: source,
        outputDir,
        moduleId,
        buildId,
        entries: { overview: { source: 'page.jsx' } },
      })
      const artifact = await openRscArtifact(outputDir)
      const worker = await startRscArtifactWorker(artifact, { signal: probe.signal })
      probe.after(() => worker.close())
      const target = { moduleId, buildId, entryId: 'overview' }
      const style = manifest.styles?.[0]
      assert.ok(style)
      const { browser, server } = manifest.targets
      assert.ok(browser)
      const path = `${assets}/${buildId}`
      const css = await readFile(join(outputDir, style), 'utf8')
      return {
        worker,
        methods: rscArtifactMethods(artifact),
        target,
        css,
        cssPath: `${path}/${style}`,
        browser,
        serverPath: `${path}/${server}`,
      }
    }

    async function listen(build: Awaited<ReturnType<typeof publish>>) {
      const rpc = await listenMicro({
        host,
        port: 0,
        registry: providerRegistry,
        services: [moduleId, 'foreign-release-pages'],
        methods: [
          ...build.methods,
          { name: publicHOMMethodsOperation, mode: RpcMode.Unary, handle: () => encodeJson(['view.overview']) },
          {
            name: 'view.overview',
            mode: RpcMode.ServerStream,
            async *handle({ data, signal }) {
              const { method, rawQuery } = decodeViewRequest(data)
              const buildId = rawQuery.build?.[0]
              const entryId = rawQuery.entry?.[0]
              const target: ViewTarget = {
                ...build.target,
                buildId: buildId ?? build.target.buildId,
                entryId: entryId ?? build.target.entryId,
              }
              yield encodeJson({ status: 200, target })
              if (method === 'HEAD' || buildId || entryId) return
              const stream = await build.worker.render({
                target,
                identifierPrefix: '0',
                input: null,
                context: null,
                signal,
              })
              try {
                yield* stream.flight
              } finally {
                await stream.close()
              }
            },
          },
        ],
      })
      probe.after(() => rpc.close())
      return rpc
    }

    const oldBuild = await publish('v1')
    const original = await listen(oldBuild)
    const head = await fetch(firstOrigin + oldBuild.cssPath, { method: 'HEAD' })
    assert.equal(head.status, 200, 'A cold Gateway serves assets before its first page request')
    assert.equal(head.headers.get('content-length'), String(Buffer.byteLength(oldBuild.css)))
    assert.equal(await head.text(), '')

    assert.deepEqual(await readdir(join(cache('one'), moduleId)), ['v1'])
    await assert.rejects(access(join(cache('two'), moduleId)), { code: 'ENOENT' })
    const initial = await fetch(origin + pagePath)
    assert.equal(initial.status, 200)
    const initialHtml = await initial.text()
    assert.match(initialHtml, /<h1>Release v1<\/h1>/u)
    assert.ok(initialHtml.includes(oldBuild.cssPath))

    const newBuild = await publish('v2')
    await listen(newBuild)
    const asset = await fetch(firstOrigin + newBuild.cssPath)
    assert.equal(asset.status, 200)
    assert.equal(await asset.text(), newBuild.css)
    await original.close()
    const cold = await startGateway('cold')
    probe.after(() => cold.stop())
    const fresh = `http://${host}:${cold.ctx.http.address()?.port}`
    await expectNativeError(await fetch(fresh + oldBuild.cssPath), 404)
    assert.match(await (await fetch(fresh + pagePath)).text(), /<h1>Release v2<\/h1>/u)
    for (const operation of ['describe', 'pull']) {
      const response = await fetch(`${origin}/-/release-pages/rsc/artifact/${operation}`, { method: 'POST' })
      assert.equal(response.status, 404)
    }

    const cancelled = new AbortController()
    const interruptedLookup = second.ctx.gatewayView.supports(newBuild.target, moduleId, cancelled.signal)
    const activeLookup = second.ctx.gatewayView.supports(newBuild.target, moduleId)
    cancelled.abort()
    await assert.rejects(interruptedLookup, { name: 'AbortError' })
    assert.equal(await activeLookup, true)

    const upgraded = await fetch(origin + pagePath)
    assert.equal(upgraded.status, 200)
    const upgradedHtml = await upgraded.text()
    assert.match(upgradedHtml, /<h1>Release v2<\/h1>/u)
    assert.ok(upgradedHtml.includes(newBuild.cssPath))
    assert.ok(!upgradedHtml.includes(oldBuild.cssPath))
    const media = 'application/vnd.ainess.rsc-navigation.v1'
    const navigation = await fetch(origin + pagePath, { headers: { Accept: media } })
    assert.equal(navigation.status, 200)
    assert.equal(navigation.headers.get('content-type')?.split(';')[0], media)
    assert.ok((await navigation.text()).includes(newBuild.cssPath))
    const previousAsset = await fetch(origin + oldBuild.cssPath)
    assert.equal(previousAsset.status, 200)
    assert.equal(await previousAsset.text(), oldBuild.css)
    const script = await fetch(`${origin}${assets}/${newBuild.target.buildId}/${newBuild.browser}`)
    assert.equal(script.status, 200)
    assert.match(script.headers.get('content-type') ?? '', /javascript/u)
    assert.ok((await script.text()).length > 0)
    await expectNativeError(await fetch(origin + newBuild.serverPath), 404)
    await expectNativeError(await fetch(`${origin}${assets}/missing/${newBuild.browser}`), 404)
    await expectNativeError(await fetch(`${origin}${pagePath}?build=missing`), 502)
    await expectNativeError(await fetch(`${origin}${pagePath}?entry=missing`), 502)
    await expectNativeError(await fetch(`${origin}/foreign-release-pages/overview`), 502)
  })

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

  const entryScript = await fetch(`${origin}/-/rsc/client/entry.js`)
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

  await t.test('applies the limit of the selected View scope method', async () => {
    const namespace = 'page-scope'
    const forwardedSizes: number[] = []
    const scope = await listenMicro({
      host,
      port: 0,
      registry: providerRegistry,
      services: [namespace],
      methods: [
        {
          name: publicHOMMethodsOperation,
          mode: RpcMode.Unary,
          handle: () => encodeJson([scopedPageMethod]),
        },
        {
          name: scopedPageMethod,
          mode: RpcMode.ServerStream,
          async *handle({ data }) {
            forwardedSizes.push(data.byteLength)
            yield encodeJson({ status: 403 })
          },
        },
      ],
    })
    try {
      const alphabet = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~']
      const keys = alphabet.flatMap(first => alphabet.map(second => first + second))
      keys.push(...keys.slice(0, 4900 - keys.length).map(key => `${key}a`))
      const baseQuery = `${keys.join('&')}&pad=`
      const headers = { host: [new URL(origin).host] }
      const size = (path: string, query: string) =>
        encodeViewRequest({
          namespace,
          method: 'GET',
          path,
          requestTarget: `/${namespace}/${path}?${query}`,
          rawQuery: Object.fromEntries(Array.from(new URLSearchParams(query), ([key, value]) => [key, [value]])),
          headers,
          requestId: '00000000-0000-0000-0000-000000000000',
        }).byteLength

      for (const [path, status] of [
        ['catalog/users/list', 403],
        ['a/b', 413],
      ] as const) {
        const namedLimit = rpcPayloadLimit(`view.${path.replaceAll('/', '.')}`)
        const scopeLimit = rpcPayloadLimit(scopedPageMethod)
        const smaller = Math.min(namedLimit, scopeLimit)
        const larger = Math.max(namedLimit, scopeLimit)
        const query = baseQuery + 'x'.repeat(Math.ceil((smaller + 1 - size(path, baseQuery)) / 2))
        const bytes = size(path, query)
        assert.ok(bytes > smaller && bytes <= larger)
        const requestTarget = `/${namespace}/${path}?${query}`
        assert.ok(Buffer.byteLength(requestTarget) + 512 < maxHeaderSize)

        const responseStatus = await new Promise<number | undefined>((resolve, reject) => {
          const request = httpGet(origin + requestTarget, { agent: false }, response => {
            response.once('error', reject)
            response.once('end', () => resolve(response.statusCode))
            response.resume()
          })
          request.once('error', reject)
        })
        assert.equal(responseStatus, status, path)
        if (status === 403) assert.deepEqual(forwardedSizes, [bytes])
      }
      assert.equal(forwardedSizes.length, 1)
    } finally {
      await scope.close()
    }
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

  if (!databaseUrl) {
    await t.test('Home and Control integration', { skip: 'Set HOME_PG_TEST_URL to run with PostgreSQL' }, () => {})
    return
  }
  const homeApp = await createHomeApp(registry.address).start()
  cleanup.push(() => homeApp.stop())
  const initialHome = await fetch(origin)
  assert.equal(initialHome.status, 200, 'Gateway picks up Home after registration')
  const initialHtml = await initialHome.text()
  assert.match(initialHtml, /id="home-navigation"/u)
  await t.test('a public home does not require the account provider', async () => {
    assert.match(initialHtml, /href="\/auth-center\/start\?scene=web"/u)
    const partial = await fetch(origin, { headers: { cookie: 'test=unavailable' } })
    assert.equal(partial.status, 200)
    assert.match(await partial.text(), /登录状态不可用/u)
  })
  assert.doesNotMatch(initialHtml, /最新文章|海岸慢车|开源项目|去登录|搜索本站|添加内容/u)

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
  await t.test('Home exclusively receives navigation by Micro and keeps it off HTTP', async () => {
    assert.equal(homeService, 'home')
    await assert.rejects(second.ctx.micro.request('gateway', frontNavigationListMethod), { code: 'NOT_FOUND' })
    assert.equal(frontNavigationListMethod, 'navigation.home.list')
    await assert.rejects(second.ctx.micro.request(homeService, frontNavigationListMethod, new Uint8Array([1])), {
      code: 'INVALID_ARGUMENT',
    })
    for (const prefix of ['', '/-']) {
      const response = await fetch(`${origin}${prefix}/home/navigation/home/list`)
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
  await t.test('the home document uses the project icon in the browser tab', () => {
    const icons = homeHtml.match(/<link\b[^>]*\brel="icon"[^>]*>/gu)
    assert.ok(icons)
    assert.equal(icons.length, 1)
    assert.match(icons[0], /href="data:image\/svg\+xml,[^"]*lucide-gallery-vertical-end/u)
  })
  const postsLink = homeHtml.match(/<a\b[^>]*\bhref="\/blog\/posts"[^>]*>/u)?.[0] ?? ''
  assert.match(postsLink, /data-slot="button-link"/u)
  assert.doesNotMatch(postsLink, /role="button"/u)
  assert.doesNotMatch(homeHtml, /href="\/blog\/[?#"]/u)
  const homeStylesheet = homeHtml.match(/<link\b[^>]*href="(\/-\/rsc\/assets\/gateway\/[^"]+\.css)"/u)?.[1]
  assert.ok(homeStylesheet)
  const homeStyle = await fetch(origin + homeStylesheet)
  assert.equal(homeStyle.status, 200)
  assert.match(homeStyle.headers.get('content-type') ?? '', /^text\/css(?:;|$)/u)
  assert.match(await homeStyle.text(), /data-ui-theme/u)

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

  const adminUserId = randomUUID()
  let role = 2
  let roleLookupUnavailable = false
  const authArtifact = await loadPublishedRscBuild(
    new URL('../../auth-center-server/dist/rsc-publication.json', import.meta.url),
    openRscArtifact,
  )
  const authorization = await listenMicro({
    host,
    port: 0,
    registry: providerRegistry,
    services: ['auth-center'],
    methods: [
      ...rscArtifactMethods(authArtifact),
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
        name: 'users.access-level',
        mode: RpcMode.Unary,
        handle({ data }) {
          assert.deepEqual(JSON.parse(Buffer.from(data).toString()), { userId: adminUserId })
          if (roleLookupUnavailable) throw new RpcError('UNAVAILABLE', 'User Center is unavailable')
          return encodeJson(role)
        },
      },
      {
        name: 'users.account',
        mode: RpcMode.Unary,
        handle({ data }) {
          assert.deepEqual(JSON.parse(Buffer.from(data).toString()), { cookie: 'test=session' })
          return encodeJson({ email: 'admin@example.com', nick_name: '管理员示例', avatar_url: null })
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
  const navigationMediaType = 'application/vnd.ainess.rsc-navigation.v1'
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
  assert.match(await homeWithControl.text(), /href="\/control\/overview"[^>]*>后台<\/a>/u)
  await t.test('HTML and Flight isolate the current account from public home data', async () => {
    for (const accept of ['text/html', navigationMediaType]) {
      const member = await fetch(origin, { headers: { ...adminHeaders, accept } })
      assert.equal(member.headers.get('cache-control'), 'no-store')
      const text = await member.text()
      assert.match(text, /管理员示例/u)
      assert.doesNotMatch(text, /test=session/u)
      const guest = await fetch(origin, { headers: { accept } })
      const anonymous = await guest.text()
      assert.doesNotMatch(anonymous, /管理员示例|admin@example.com/u)
      assert.match(anonymous, /auth-center\/start/u)
    }
  })

  const saveLayout = (body: unknown, headers: Record<string, string> = adminHeaders) =>
    fetch(`${origin}/-/control/overview`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  const empty = { revision: 0, blocks: [] }
  await t.test('only a current administrator can change the homepage through Control', async () => {
    assert.deepEqual(await getHomeLayout(first.ctx.micro), { ...empty, site: siteDefaults })
    assert.equal((await saveLayout(empty, {})).status, 401)
    role = 1
    try {
      assert.equal((await saveLayout(empty)).status, 403)
    } finally {
      role = 2
    }
    assert.equal((await saveLayout(empty, { ...adminHeaders, origin: 'https://other.example' })).status, 403)
    assert.equal((await fetch(`${origin}/-/control/overview`, { headers: adminHeaders })).status, 405)
    for (const method of ['layout', 'save']) {
      assert.equal((await fetch(`${origin}/-/home/navigation/home/${method}`)).status, 404)
    }
    for (const block of [
      { kind: 'link', text: 'test', href: 'javascript:alert(1)' },
      { kind: 'image', src: 'data:text/html,test', alt: 'demo' },
      { kind: 'rsc', namespace: 'control', id: 'control' },
      { kind: 'rsc', namespace: 'blog', id: 'future' },
      {
        kind: 'columns',
        columns: [
          { width: 50, blocks: [{ kind: 'rsc', namespace: 'blog', id: 'future' }] },
          { width: 50, blocks: [] },
        ],
      },
    ]) {
      assert.equal((await saveLayout({ ...empty, blocks: [block] })).status, 400)
    }
    assert.deepEqual(await getHomeLayout(second.ctx.micro), { ...empty, site: siteDefaults })
  })

  await t.test('only selected contributions render, in the saved order and at their current build', async probe => {
    const { manifest } = authArtifact
    const snapshot = {
      namespace: 'auth-center',
      revision: 1,
      entries: [
        {
          id: 'fragment',
          title: '首页区块',
          rsc: { moduleId: manifest.moduleId, buildId: manifest.buildId, entryId: manifest.entries[0] },
        },
        {
          id: 'unpublished-fragment',
          title: '待发布区块',
          rsc: { moduleId: manifest.moduleId, buildId: 'unpublished', entryId: manifest.entries[0] },
        },
      ],
    }
    await registerFrontNavigation(second.ctx.micro, snapshot)
    try {
      assert.doesNotMatch(await (await fetch(origin)).text(), /首页服务区块/u)
      const view = await (
        await fetch(origin + overviewPath, {
          headers: { ...adminHeaders, Accept: navigationMediaType },
        })
      ).text()
      assert.match(view, /首页区块/u)
      const ref = { kind: 'rsc', namespace: snapshot.namespace, id: 'fragment' }
      const layout = {
        revision: 0,
        blocks: [
          { kind: 'site-intro' },
          { kind: 'heading', text: '自有标题' },
          ref,
          { kind: 'paragraph', text: '内容 <script>test</script>' },
          { kind: 'image', src: 'https://example.com/image.png', alt: '示意图片' },
          { kind: 'link', text: '站内链接', href: '/control/overview' },
        ],
      }
      for (const extra of [{ title: '覆盖服务' }, { input: {} }, { rsc: snapshot.entries[0].rsc }]) {
        assert.equal((await saveLayout({ ...layout, blocks: [{ ...ref, ...extra }] })).status, 400)
      }
      const saves = await Promise.all([saveLayout(layout), saveLayout(layout)])
      assert.deepEqual(saves.map(item => item.status).sort(), [200, 409])
      assert.deepEqual(await saves.find(item => item.ok)?.json(), { revision: 1 })
      assert.deepEqual(await getHomeLayout(first.ctx.micro), { ...layout, revision: 1, site: siteDefaults })
      const otherOrigin = `http://${host}:${first.ctx.http.address()?.port}`
      const copy = await (await fetch(otherOrigin)).text()
      assert.match(copy, /个人网站/u)
      assert.doesNotMatch(copy, /aria-label="站点介绍"/u)
      assert.match(copy, /data-slot="site-intro"[^>]*><h2[^>]*>自有标题/u)
      assert.equal((await saveLayout({ ...layout, title: '编辑后的站名', footer: '页脚落款' })).status, 400)
      assert.doesNotMatch(copy, /<script>test<\/script>/u)
      for (const text of ['自有标题', '首页服务区块', '内容 ', '示意图片', '站内链接']) {
        assert.ok(copy.includes(text), text)
      }
      assert.equal((await saveLayout({ ...layout, revision: 1, blocks: [ref] })).status, 200)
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
      await registerFrontNavigation(second.ctx.micro, { ...snapshot, revision: 2, entries: [] })
      assert.doesNotMatch(await (await fetch(origin)).text(), /首页服务区块/u)
      assert.equal((await saveLayout({ ...layout, revision: 2, blocks: [ref] })).status, 200)
      await registerFrontNavigation(second.ctx.micro, {
        ...snapshot,
        revision: 3,
        entries: [{ ...snapshot.entries[1], id: 'fragment' }],
      })
      assert.doesNotMatch(await (await fetch(origin)).text(), /首页服务区块/u)
      await registerFrontNavigation(second.ctx.micro, { ...snapshot, revision: 4 })
      assert.match(await (await fetch(origin)).text(), /首页服务区块/u)
      assert.equal((await saveLayout({ ...empty, revision: 3 })).status, 200)
      assert.doesNotMatch(await (await fetch(origin)).text(), /首页服务区块|页脚落款/u)
    } finally {
      await registerFrontNavigation(second.ctx.micro, { ...snapshot, revision: 5, entries: [] })
    }
  })

  async function expectAdminError(probe: TestContext, path: string, status: number, heading: string) {
    const errors = probe.mock.method(console, 'error')
    const response = await fetch(origin + path, { headers: adminHeaders })
    assert.equal(response.status, status)
    assert.match(response.headers.get('content-type') ?? '', /^text\/html(?:;|$)/u)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const html = await response.text()
    const messages = errors.mock.calls.map(call => call.arguments.join(' ')).join('\n')
    assert.doesNotMatch(messages, /unique "key" prop/u)
    assert.match(html, new RegExp(`<div\\b[^>]*\\bdata-page-error="${status}"`, 'u'))
    assert.ok(html.includes(heading), `The Admin error page includes the status heading ${heading}`)
    assert.match(html, /返回首页/u)
    if (status === 403) assert.match(html, /data-slot="sidebar"/u)
    else assert.doesNotMatch(html, /<header\b|data-site-layout="control"|data-slot="sidebar"/u)
  }

  const anonymous = await fetch(origin + overviewPath, { redirect: 'manual' })
  assert.equal(anonymous.status, 302)
  assert.match(anonymous.headers.get('location') ?? '', /^\/auth-center\/start\?/u)
  await t.test('renders the Admin error page when an authenticated user lacks access', async probe => {
    role = 1
    try {
      await expectAdminError(probe, overviewPath, 403, '没有访问权限')
      const head = await fetch(origin + overviewPath, { headers: adminHeaders, method: 'HEAD' })
      assert.equal(head.status, 403)
      assert.match(head.headers.get('content-type') ?? '', /^text\/html(?:;|$)/u)
      assert.equal(await head.text(), '')
      const fragment = await fetch(origin + overviewPath, {
        headers: {
          ...adminHeaders,
          Accept: 'application/vnd.ainess.rsc-navigation.v1, text/html;q=0.5',
          'x-ainess-rsc-slot': '1',
        },
      })
      assert.equal(fragment.status, 403)
      assert.match(fragment.headers.get('vary') ?? '', /\bAccept\b/iu)
      assert.doesNotMatch(await fragment.text(), /data-page-error/u)
    } finally {
      role = 2
    }
  })
  await t.test('renders an Admin page error when the role lookup service is unavailable', async probe => {
    roleLookupUnavailable = true
    try {
      await expectAdminError(probe, overviewPath, 503, '服务暂时不可用')
    } finally {
      roleLookupUnavailable = false
    }
  })
  await t.test('preserves native 404 responses when no page controller handled the request', async () => {
    for (const path of ['/control/not-found', '/blog/moderation/not-published']) {
      await expectNativeError(await fetch(origin + path, { headers: adminHeaders }), 404)
    }
    const api = await fetch(`${origin}/-/control/not-found`, { headers: adminHeaders })
    assert.equal(api.status, 404)
    assert.match(api.headers.get('content-type') ?? '', /^application\/json(?:;|$)/u)
    assert.equal((await api.json()).error, 'No matching service route')
  })
  const overviewHead = await fetch(origin + overviewPath, { headers: adminHeaders, method: 'HEAD' })
  assert.equal(overviewHead.status, 200)
  assert.match(overviewHead.headers.get('content-type') ?? '', /^text\/html(?:;|$)/u)
  assert.equal(await overviewHead.text(), '')

  const overview = await fetch(origin + overviewPath, { headers: adminHeaders })
  const overviewHtml = await overview.text()
  assert.equal(overview.status, 200, `${overviewHtml}\n${adminErrors}`)
  assert.equal(overview.headers.get('cache-control'), 'no-store')
  assert.match(overviewHtml, viewport)
  assert.match(overviewHtml, /<title>后台<\/title>/u)
  assert.match(overviewHtml, /data-site-layout="control"/u)
  assert.match(overviewHtml, /<h1\b[^>]*>控制台<\/h1>/u)
  assert.match(overviewHtml, /data-slot="sidebar-gap"/u)
  assert.match(overviewHtml, /data-slot="sidebar-container"/u)
  assert.match(overviewHtml, /data-slot="sidebar-header"/u)
  assert.match(overviewHtml, /data-slot="sidebar-content"/u)
  assert.match(overviewHtml, /data-slot="sidebar-footer"/u)
  assert.match(overviewHtml, /<button\b(?=[^>]*aria-haspopup="menu")[^>]*aria-label="个人网站"/u)
  assert.match(overviewHtml, /<button\b(?=[^>]*aria-haspopup="menu")[^>]*aria-label="账户菜单"/u)
  assert.match(overviewHtml, />管理员示例<\//u)
  assert.match(overviewHtml, />admin@example\.com<\//u)
  assert.match(overviewHtml, /data-slot="sidebar-rail"/u)
  assert.match(overviewHtml, /<button\b[^>]*\bdata-slot="sidebar-trigger"/u)
  const overviewLink = overviewHtml.match(/<a\b(?=[^>]*data-slot="sidebar-menu-button")[^>]*aria-current="page"[^>]*>/u)
  assert.ok(overviewLink)
  assert.match(overviewLink[0], /\sdata-active="false"/u)
  assert.match(overviewHtml, /<[^>]+\bdata-slot="breadcrumb-page"[^>]*>编排<\//u)
  assert.match(overviewHtml, /<main\b[^>]*data-slot="sidebar-inset"/u)
  assert.match(overviewHtml, /首页编排/u)
  assert.match(overviewHtml, /<link\b[^>]*\bdata-ainess-rsc-style\b[^>]*\bhref="\/-\/rsc\/assets\/control\//u)
  const clientEntry = '/-/rsc/client/entry.js'
  assert.ok(overviewHtml.includes(`<script type="module" src="${clientEntry}"`))

  const flight = await fetch(origin + overviewPath, { headers: { ...adminHeaders, Accept: navigationMediaType } })
  assert.equal(flight.status, 200)
  assert.equal(flight.headers.get('cache-control'), 'no-store')
  assert.equal(flight.headers.get('content-type')?.split(';')[0], navigationMediaType)
  const navigation = await flight.text()
  assert.ok(navigation.includes(`"clientEntry":"${clientEntry}"`))
  assert.match(navigation, /"ControlLayout"/u)
  assert.match(navigation, /"overview":"\/control\/overview"/u)

  await t.test('browser navigation and homepage editing', async probe => {
    const browser = await chromium.launch({ channel: 'chrome' }).catch(error => {
      if (!error.message.includes("Chromium distribution 'chrome' is not found")) throw error
      probe.skip('Google Chrome is required for browser navigation')
    })
    if (!browser) return
    probe.after(() => browser.close())
    const errors: string[] = []
    const cookie = { name: 'test', value: 'session', url: origin }
    await probe.test('the homepage frame keeps the published navigation accessible at both widths', async () => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      page.on('pageerror', error => errors.push(error.message))
      await page.context().addCookies([cookie])
      await page.goto(origin, { waitUntil: 'networkidle' })
      const header = page.locator('header')
      const menu = page.getByRole('button', { name: '导航菜单' })
      const navigation = page.locator('#home-navigation')
      const desktopLinks = await navigation
        .getByRole('link')
        .evaluateAll(links => links.map(a => a.getAttribute('href')))
      assert.deepEqual(desktopLinks, ['/', overviewPath])
      assert.deepEqual(await header.boundingBox(), { x: 240, y: 0, width: 960, height: 88 })
      assert.equal(await header.locator('svg.lucide-gallery-vertical-end').count(), 1)
      const account = header.getByRole('button', { name: '账户菜单' })
      assert.match((await account.textContent()) ?? '', /管理员示例/u)
      assert.equal((await navigation.locator('..').boundingBox())?.height, 40)
      await account.click()
      const profile = page.getByRole('menuitem', { name: '修改个人信息' })
      const memberMenu = page.getByRole('menu')
      assert.equal(await memberMenu.locator('[data-slot="dropdown-menu-separator"]').count(), 2)
      assert.equal(await memberMenu.locator('[data-slot="avatar"].rounded-lg').count(), 1)
      assert.equal(await profile.locator('svg.lucide-badge-check').count(), 1)
      assert.equal(await profile.getAttribute('href'), '/user-center/profile')
      await page.getByRole('menuitem', { name: '退出登录' }).click()
      const confirm = page.getByRole('alertdialog')
      await confirm.getByRole('button', { name: '取消' }).click()
      await confirm.waitFor({ state: 'hidden' })
      assert.ok(await account.evaluate(el => el === document.activeElement))
      assert.ok(await menu.isHidden())
      const current = navigation.locator('[aria-current="page"] [aria-hidden="true"]')
      assert.equal(await current.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(244, 96, 42)')
      assert.equal(await page.locator('main').textContent(), '')
      assert.equal(await page.locator('footer a').getAttribute('href'), '#top')
      assert.ok(await page.locator('header#top').isVisible())

      await page.setViewportSize({ width: 390, height: 844 })
      assert.deepEqual(await header.boundingBox(), { x: 22, y: 0, width: 346, height: 80 })
      assert.ok(await account.isVisible())
      assert.ok(await navigation.getByRole('link', { name: '首页' }).isHidden())
      await menu.press('Enter')
      const sheet = page.getByRole('menu')
      await sheet.waitFor()
      assert.deepEqual(
        await sheet.getByRole('menuitem').evaluateAll(links => links.map(a => a.getAttribute('href'))),
        desktopLinks,
      )
      await page.keyboard.press('Escape')
      await sheet.waitFor({ state: 'hidden' })
      assert.ok(await menu.evaluate(el => el === document.activeElement))
      await menu.click()
      await sheet.getByRole('menuitem', { name: '后台', exact: true }).click()
      await page.locator('[data-site-layout="control"]').waitFor()
      await page.goBack()
      await menu.waitFor()
      assert.ok(await sheet.isHidden())
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.close()
    })

    await probe.test('the editor and its preview use the live header without leaving the draft', async t => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, reducedMotion: 'reduce' })
      t.after(() => page.close())
      page.setDefaultTimeout(5000)
      page.on('pageerror', error => errors.push(error.message))
      await page.context().addCookies([cookie])
      const headerStyle = (root: Locator) =>
        root.locator('[data-slot="home-menu"]').evaluate(node => {
          const style = getComputedStyle(node)
          return {
            height: style.height,
            radius: style.borderRadius,
            account: node.querySelector(':scope > button[aria-haspopup="menu"]')?.textContent,
            links: Array.from(node.querySelectorAll('nav a'), link => ({
              href: link.getAttribute('href'),
              label: link.textContent,
              current: link.getAttribute('aria-current'),
              color: getComputedStyle(link).color,
              size: getComputedStyle(link).fontSize,
            })),
          }
        })
      await page.goto(origin, { waitUntil: 'networkidle' })
      const live = await headerStyle(page.locator('header'))
      await page.goto(origin + overviewPath, { waitUntil: 'networkidle' })
      const canvas = page.getByRole('region', { name: '首页画布' })
      const preview = page.getByRole('dialog', { name: '首页预览' })
      const open = page.getByRole('button', { name: '预览', exact: true })
      assert.equal(await canvas.getByRole('button', { name: '编辑站点名称' }).count(), 0)
      for (const root of [canvas, preview]) {
        if (root === preview) await open.click()
        await root.waitFor()
        assert.equal(await root.locator('[data-slot="home-menu"]').count(), 1)
        assert.deepEqual(await headerStyle(root), live)
        assert.equal(await root.locator('header svg.lucide-gallery-vertical-end').count(), 1)
        const current = root.locator('nav [aria-current="page"] [aria-hidden="true"]')
        assert.equal(await current.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(244, 96, 42)')
        const links = root.getByRole('navigation', { name: '站点导航' }).getByRole('link')
        assert.equal(await links.count(), live.links.length)
        for (const link of await links.all()) assert.equal(await link.getAttribute('target'), '_blank')
        const account = root.getByRole('button', { name: '首页账号' })
        assert.match((await account.textContent()) ?? '', /管理员示例/u)
        await account.press('Enter')
        const menu = page.getByRole('menu')
        await menu.getByText('admin@example.com').waitFor()
        const profile = menu.getByRole('menuitem', { name: '修改个人信息' })
        assert.equal(await profile.getAttribute('href'), '/user-center/profile')
        assert.equal(await profile.getAttribute('target'), '_blank')
        assert.equal(await menu.getByText('退出登录').count(), 0)
        await page.keyboard.press('Escape')
        await menu.waitFor({ state: 'hidden' })
        assert.ok(await root.isVisible())
      }
      await page.setViewportSize({ width: 320, height: 740 })
      for (const root of [preview, canvas]) {
        const toggle = root.getByRole('button', { name: '导航菜单' })
        await toggle.click()
        const menu = page.getByRole('menu')
        await menu.waitFor()
        assert.deepEqual(
          await menu.getByRole('menuitem').evaluateAll(links => links.map(a => a.getAttribute('href'))),
          live.links.map(item => item.href),
        )
        assert.equal(await menu.locator('a:not([target="_blank"])').count(), 0)
        await page.keyboard.press('Escape')
        await menu.waitFor({ state: 'hidden' })
        const brand = root.locator('header').getByText(siteDefaults.name, { exact: true })
        const size = await brand.evaluate(el => ({
          height: el.clientHeight,
          line: Number.parseFloat(getComputedStyle(el).lineHeight),
        }))
        assert.equal(size.height, size.line, 'the site name fits on one line with the compact menu')
        assert.ok(await root.locator('header').evaluate(el => el.scrollWidth <= el.clientWidth))
        if (root === preview) {
          await page.keyboard.press('Escape')
          await preview.waitFor({ state: 'hidden' })
        }
      }
      assert.equal(page.url(), origin + overviewPath)
      assert.equal(await page.getByRole('button', { name: '保存更改' }).count(), 0)
      assert.equal((await getHomeLayout(first.ctx.micro)).site.name, siteDefaults.name)
    })

    await probe.test('the New York sidebar collapses to icons, restores focus and becomes a mobile drawer', async t => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
      t.after(() => page.close())
      page.setDefaultTimeout(5000)
      page.on('pageerror', error => errors.push(error.message))
      await page.context().addCookies([cookie])
      await page.goto(origin + overviewPath, { waitUntil: 'networkidle' })
      const toggle = page.getByRole('button', { name: '切换侧栏' }).first()
      const panel = page.locator('[data-slot="sidebar-container"]')
      const account = page.getByRole('button', { name: '账户菜单' })
      assert.equal((await panel.boundingBox())?.width, 256)
      const site = page.getByRole('button', { name: '个人网站' })
      const projectIcon = 'svg.lucide-gallery-vertical-end'
      assert.equal(await site.locator(projectIcon).count(), 1)
      await site.click()
      const siteLink = page.getByRole('menuitem', { name: '首页', exact: true })
      await siteLink.waitFor()
      assert.equal(await siteLink.getAttribute('href'), '/')
      assert.equal(await page.locator('[role=menuitem][href^="/control/"]').count(), 0)
      assert.equal(await siteLink.locator(projectIcon).count(), 1)
      await page.keyboard.press('Escape')
      await siteLink.waitFor({ state: 'hidden' })
      assert.equal(await account.getAttribute('data-state'), 'closed')
      await account.press('Enter')
      await page.getByRole('menuitem', { name: '退出登录' }).click()
      const confirmation = page.getByRole('alertdialog', { name: '退出登录？' })
      await confirmation.waitFor()
      await page.waitForFunction(() => document.activeElement?.textContent === '取消')
      await page.route('**/-/auth-center/logout?*', route => route.fulfill({ status: 503 }))
      const confirm = confirmation.getByRole('button', { name: '确认退出' })
      await confirm.click()
      await confirmation.getByText('退出登录失败，请重试。').waitFor()
      assert.ok(await confirm.isEnabled())
      await page.keyboard.press('Escape')
      await confirmation.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '账户菜单')
      await page.keyboard.press('Control+b')
      await page.waitForFunction(
        () => document.querySelector('[data-slot="sidebar-container"]')?.getBoundingClientRect().width === 48,
      )
      assert.equal((await panel.boundingBox())?.width, 48)
      assert.ok(await site.locator(projectIcon).isVisible())
      await account.hover()
      const overview = page.locator('[data-sidebar="menu-button"][aria-current="page"]')
      await overview.hover()
      await page.getByRole('tooltip', { name: '编排' }).waitFor()
      await page.locator('[data-slot="sidebar-trigger"]').click()
      await page.waitForFunction(
        () => document.querySelector('[data-slot="sidebar"]')?.getAttribute('data-state') === 'expanded',
      )
      await page.setViewportSize({ width: 390, height: 844 })
      await panel.waitFor({ state: 'detached' })
      await toggle.press('Enter')
      const drawer = page.getByRole('dialog', { name: '控制台导航' })
      await drawer.getByRole('link', { name: '编排' }).waitFor()
      assert.equal((await drawer.boundingBox())?.width, 288)
      assert.ok(await site.locator(projectIcon).isVisible())
      await site.click()
      await siteLink.waitFor()
      assert.equal(await siteLink.getAttribute('href'), '/')
      await page.keyboard.press('Escape')
      await siteLink.waitFor({ state: 'hidden' })
      await page.keyboard.press('Escape')
      await drawer.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-slot') === 'sidebar-trigger')
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    })

    await probe.test('missing versioned assets leave refresh to the user', async () => {
      const page = await browser.newPage()
      await page.context().addCookies([cookie])
      await page.goto(origin, { waitUntil: 'networkidle' })
      const documents: string[] = []
      page.on('request', request => {
        if (request.isNavigationRequest()) documents.push(request.url())
      })
      const css = '**/-/rsc/assets/control/**/*.css'
      await page.route(css, route => route.fulfill({ status: 404, body: 'Not Found' }))
      const link = page.locator(`#home-navigation a[href="${overviewPath}"]`)
      const failed = page.waitForResponse(response => response.status() === 404 && response.url().endsWith('.css'))
      await link.click()
      await failed
      await page.waitForFunction(
        () =>
          !document.querySelector('link[rel="stylesheet"][href*="/rsc/assets/control/"]') || location.pathname !== '/',
      )
      await page.waitForLoadState('networkidle')
      assert.deepEqual(documents, [])
      assert.equal(page.url(), `${origin}/`)
      await page.unroute(css)
      await page.reload({ waitUntil: 'networkidle' })
      await link.click()
      await page.locator('[data-site-layout="control"]').waitFor()
      assert.deepEqual(documents, [`${origin}/`])
      await page.close()
    })

    await probe.test('click, back and forward use Flight in the original document', async () => {
      const page = await browser.newPage()
      page.on('pageerror', error => errors.push(error.message))
      await page.context().addCookies([cookie])
      const scripts: string[] = []
      page.on('request', request => {
        if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname)
      })
      await page.goto(origin, { waitUntil: 'networkidle' })
      const gatewayScripts = () => scripts.filter(path => path.startsWith('/-/rsc/client/')).sort()
      const homeScripts = [
        clientEntry,
        '/-/rsc/client/jsx-runtime.js',
        '/-/rsc/client/react-dom.js',
        '/-/rsc/client/react.js',
        '/-/rsc/client/runtime.js',
      ]
      assert.deepEqual(gatewayScripts(), homeScripts)
      const documents: string[] = []
      const flights: string[] = []
      page.on('response', response => {
        if (response.request().isNavigationRequest()) documents.push(response.url())
        if (response.headers()['content-type']?.startsWith(navigationMediaType)) flights.push(response.url())
      })

      const overviewLink = page.locator(`#home-navigation a[href="${overviewPath}"]`)
      const consolePage = page.locator('[data-site-layout="control"]')
      const homeCss = page.locator(`link[rel="stylesheet"][href="${homeStylesheet}"]`)
      assert.equal(await homeCss.count(), 1)
      await overviewLink.click()
      await consolePage.waitFor()
      assert.equal(page.url(), origin + overviewPath)
      await homeCss.waitFor({ state: 'detached' })
      await page.goBack()
      await overviewLink.waitFor()
      assert.equal(await homeCss.count(), 1)
      await page.goForward()
      await consolePage.waitFor()
      await homeCss.waitFor({ state: 'detached' })
      const tabIcon = page.locator('head link[rel="icon"]')
      assert.equal(await page.locator('link[rel="icon"]').count(), 1)
      assert.ok((await tabIcon.getAttribute('href'))?.includes('lucide-gallery-vertical-end'))
      assert.deepEqual(documents, [])
      assert.deepEqual(flights, [origin + overviewPath, `${origin}/`, origin + overviewPath])
      assert.deepEqual(gatewayScripts(), homeScripts)
      for (const path of scripts) assert.match(path, /\.js$/u)
      await page.getByRole('button', { name: '添加内容', exact: true }).click()
      await page.getByText('暂无服务发布的区块').waitFor()
      await page.keyboard.press('Escape')
      await page.getByText('暂无服务发布的区块').waitFor({ state: 'hidden' })
      await page.goBack()
      await overviewLink.waitFor()
      await page.context().clearCookies()
      await overviewLink.click()
      await page.waitForURL('**/auth-center/start?*')
      assert.equal(new URL(page.url()).searchParams.get('returnTo'), overviewPath)
      await page.close()
    })

    await probe.test(
      'edits inline, arranges and resizes columns, then previews and saves a full-width service',
      async editor => {
        const page = await browser.newPage()
        page.on('pageerror', error => errors.push(error.message))
        await page.context().addCookies([cookie])
        const manifest = await loadPublishedRscBuild(
          new URL('../../auth-center-server/dist/rsc-publication.json', import.meta.url),
          openRscArtifact,
        )
        const { moduleId, buildId, entries } = manifest.manifest
        const snapshot = {
          namespace: moduleId,
          revision: 6,
          entries: [{ id: 'experiment', title: '互动实验', rsc: { moduleId, buildId, entryId: entries[0] } }],
        }
        await registerFrontNavigation(second.ctx.micro, snapshot)
        editor.after(() => registerFrontNavigation(second.ctx.micro, { ...snapshot, revision: 7, entries: [] }))
        await page.goto(origin + overviewPath, { waitUntil: 'networkidle' })
        const button = (name: string) => page.getByRole('button', { name, exact: true })
        page.setDefaultTimeout(6000)
        const menu = (name: string) => page.getByRole('menuitem', { name, exact: true })
        const action = async (kind: string, name: string) => {
          await button(`${kind}操作`).click()
          await menu(name).click()
        }
        const add = async (kind: string) => {
          await button('添加内容').click()
          await button(kind).click()
        }
        const apply = async () => {
          await button('完成编辑').click()
          await button('完成编辑').waitFor({ state: 'hidden' })
        }
        const drag = async (from: Locator, to: Locator, x = 0.5, y = 0.5) => {
          const start = await from.boundingBox()
          const end = await to.boundingBox()
          assert.ok(start && end)
          await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
          await page.mouse.down()
          await page.mouse.move(end.x + end.width * x, end.y + end.height * y, { steps: 20 })
          await page.locator('[data-insertion]').first().waitFor()
          await page.mouse.up()
          await page.locator('[data-insertion]').waitFor({ state: 'hidden' })
        }
        assert.equal(await button('保存更改').count(), 0)
        assert.equal(await button('查看首页').count(), 0)
        await page.setViewportSize({ width: 375, height: 812 })
        const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
        assert.ok(await fits())
        await add('三栏布局')
        await page.getByText('窄屏纵排').waitFor()
        assert.equal(await page.locator('[data-col]').count(), 3)
        await action('分栏', '移除整行')
        assert.equal(await button('编辑站点名称').count(), 0)
        assert.equal(await button('编辑页脚').count(), 0)
        await add('标题')
        await page.getByLabel('标题文本').fill('编排标题')
        await apply()
        await button('标题操作').click()
        assert.ok(await menu('上移').isDisabled())
        await page.keyboard.press('Escape')
        await add('互动实验')
        const rows = page.getByRole('list', { name: '正文区块' }).getByRole('listitem')
        const block = rows.filter({ hasText: '互动实验' })
        assert.equal(await block.getByRole('button', { name: /编辑/u }).count(), 0)
        assert.ok(await block.getByText(`由 ${moduleId} 服务提供`).isVisible())
        await button('互动实验操作').click()
        assert.equal(await menu('转为分栏').count(), 0)
        await page.keyboard.press('Escape')
        assert.ok(await fits())
        await page.setViewportSize({ width: 1440, height: 1000 })
        await add('段落')
        await page.getByLabel('段落文本').fill('第一版')
        await apply()
        await button('编辑段落').dblclick()
        await page.getByLabel('段落文本').fill('撤销这段修改')
        await page.keyboard.press('Escape')
        await page.getByText('第一版', { exact: true }).dblclick()
        await page.getByLabel('段落文本').fill('编排段落')
        await apply()
        await button('拖动标题').focus()
        await page.keyboard.press('Space')
        await page.keyboard.press('ArrowDown')
        await page.locator('[data-insertion=after]').waitFor()
        await page.keyboard.press('Escape')
        await page.locator('[data-insertion]').waitFor({ state: 'hidden' })
        assert.match((await rows.first().textContent()) ?? '', /编排标题/u)
        await action('标题', '下移')
        assert.match((await rows.first().textContent()) ?? '', /互动实验/u)
        await drag(button('拖动标题'), block, 0.98, 0.2)
        assert.match((await rows.first().textContent()) ?? '', /编排标题/u)
        await add('链接')
        await page.getByLabel('链接文字').fill('我的文章')
        await page.getByLabel('链接地址').fill('javascript:alert(1)')
        await button('完成编辑').click()
        await page.getByText(/站内路径/u).waitFor()
        assert.ok(await button('预览').isDisabled())
        assert.equal(await button('保存更改').count(), 0)
        await page.getByLabel('链接地址').fill('/blog/posts')
        await apply()
        await add('图片')
        await page.route('**/image.svg', route =>
          route.fulfill({
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="18"/>',
          }),
        )
        await page.getByLabel('图片地址').fill('/image.svg')
        await page.getByLabel('替代文本').fill('插图')
        await apply()
        assert.equal(await page.getByRole('img', { name: '插图' }).getAttribute('src'), '/image.svg')
        await action('图片', '移除')
        const center = async (node: Locator) => {
          const rect = await node.boundingBox()
          assert.ok(rect)
          return rect.y + rect.height / 2
        }
        await button('编辑链接').hover()
        assert.equal(
          await button('编辑链接').evaluate(node => getComputedStyle(node).backgroundColor),
          'rgba(0, 0, 0, 0)',
        )
        const middle = await center(button('编辑链接'))
        for (const label of ['拖动链接', '链接操作']) assert.ok(Math.abs((await center(button(label))) - middle) < 1)
        await drag(button('拖动链接'), rows.filter({ hasText: '编排段落' }), 0.99)
        const cols = page.locator('[data-col]')
        const handle = page.locator('[data-slot=resizable-handle]')
        assert.equal(await cols.count(), 2)
        assert.equal(await cols.getByText('互动实验').count(), 0)
        await button('调整分栏布局').click()
        await menu('左宽右窄').click()
        await page.getByText('60% / 40%').waitFor()
        await button('调整分栏布局').click()
        await menu('四栏等宽').click()
        await cols.nth(3).waitFor()
        await button('在第3栏添加内容').click()
        await menu('段落').click()
        await page.getByLabel('段落文本').fill('附加内容')
        await apply()
        await button('调整分栏布局').click()
        await menu('两栏等宽').click()
        await cols.nth(1).getByText('附加内容').waitFor()
        await drag(cols.nth(1).getByRole('button', { name: '拖动段落' }), cols.first(), 0.5, 0.9)
        await cols.first().getByText('附加内容').waitFor()
        const bounds = await handle.boundingBox()
        assert.ok(bounds)
        await page.mouse.move(bounds.x, bounds.y + 10)
        await page.mouse.down()
        await page.mouse.move(bounds.x + 55, bounds.y + 10, { steps: 12 })
        await page.mouse.up()
        const ratio = async (columns: Locator) =>
          columns.evaluateAll(nodes => nodes[0].getBoundingClientRect().width / nodes[1].getBoundingClientRect().width)
        const custom = await ratio(cols)
        assert.ok(Math.abs((await center(button('编辑段落').first())) - (await center(button('编辑链接')))) < 1)
        assert.ok(custom > 1.2)
        await page.setViewportSize({ width: 375, height: 812 })
        await page.getByText('窄屏纵排').waitFor()
        assert.ok(await fits())
        await page.setViewportSize({ width: 1440, height: 1000 })
        await handle.waitFor()
        assert.ok(Math.abs((await ratio(cols)) - custom) < 0.01)
        await button('预览').click()
        const appearance = (root: Locator) =>
          Promise.all(
            ['编排标题', '编排段落', '我的文章'].map(text =>
              root.getByText(text, { exact: true }).evaluate(element => {
                const { fontFamily, fontSize, lineHeight, color } = getComputedStyle(element)
                return { fontFamily, fontSize, lineHeight, color, icon: !!element.querySelector('svg') }
              }),
            ),
          )
        const dialog = page.getByRole('dialog', { name: '首页预览' })
        const preview = await appearance(dialog)
        assert.equal(await dialog.locator('[data-slot="site-intro"] pre').count(), 0)
        const checkFirstLine = async (root: Locator) => {
          const text = await center(root.getByText('编排段落', { exact: true }))
          const link = await center(root.getByText('我的文章', { exact: true }))
          assert.ok(Math.abs(text - link) < 1, `paragraph center ${text}, link center ${link}`)
        }
        await dialog.evaluate(async node => {
          await Promise.all(node.getAnimations().map(animation => animation.finished))
        })
        await checkFirstLine(dialog)
        assert.ok(await dialog.getByText('互动实验').isVisible())
        assert.equal(await dialog.locator('[data-slot=resizable-handle]').count(), 0)
        const grid = '[data-slot=responsive-columns] > div > div'
        assert.ok(Math.abs((await ratio(dialog.locator(grid))) - custom) < 0.01)
        assert.doesNotMatch(await (await fetch(origin)).text(), /编排标题|首页服务区块/u)
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'hidden' })
        await button('保存更改').click()
        await page.getByText('已保存', { exact: true }).waitFor()
        await page.reload({ waitUntil: 'networkidle' })
        await page.getByText('编排段落', { exact: true }).waitFor()
        await handle.waitFor()
        assert.ok(Math.abs((await ratio(cols)) - custom) < 0.01)
        const home = await browser.newPage()
        home.on('pageerror', error => errors.push(error.message))
        await home.goto(origin, { waitUntil: 'networkidle' })
        assert.equal(await home.title(), siteDefaults.name)
        assert.equal(await home.locator('header h1').textContent(), siteDefaults.name)
        assert.equal(await home.locator('main h2').evaluate(el => getComputedStyle(el).fontSize), '48px')
        assert.equal(await home.locator('[data-slot="site-intro"] pre').count(), 0)
        assert.equal(
          await home
            .locator('main p')
            .filter({ hasText: '编排段落' })
            .evaluate(el => getComputedStyle(el).color),
          'oklch(0.556 0 0)',
        )
        assert.deepEqual(preview, await appearance(home.locator('main')))
        await checkFirstLine(home.locator('main'))
        assert.match((await home.locator('footer').textContent()) ?? '', /个人网站/u)
        assert.match(
          (await home.locator('main').textContent()) ?? '',
          /编排标题[\s\S]*首页服务区块[\s\S]*编排段落[\s\S]*我的文章/u,
        )
        assert.ok(Math.abs((await ratio(home.locator(grid))) - custom) < 0.01)
        await home.setViewportSize({ width: 375, height: 812 })
        assert.equal(await home.locator('main h2').evaluate(el => getComputedStyle(el).fontSize), '34px')
        const positions = await home.locator(grid).evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().top))
        assert.ok(positions[1] > positions[0])
        await home.close()
        await button('添加内容').click()
        assert.ok(await button('互动实验').isDisabled())
        await button('收起').click()
        await action('互动实验', '移除')
        await button('保存更改').click()
        await page.getByText('已保存', { exact: true }).waitFor()
        assert.doesNotMatch(await (await fetch(origin)).text(), /首页服务区块/u)
        const { revision } = await getHomeLayout(first.ctx.micro)
        assert.equal(
          (await saveLayout({ revision, blocks: [{ kind: 'paragraph', text: '其他窗口的新内容' }] })).status,
          200,
        )
        await action('链接', '移除')
        assert.equal(await cols.count(), 0)
        assert.ok(await page.getByText('附加内容').isVisible())
        await button('保存更改').click()
        await page.getByText(/首页已有更新/u).waitFor()
        assert.equal((await getHomeLayout(second.ctx.micro)).blocks.at(0)?.kind, 'paragraph')
        await page.close()
      },
    )
    assert.deepEqual(errors, [])
  })

  await t.test('renders published Admin links and explicit groups in order', async probe => {
    const path = 'moderation/queue'
    await registerAdminNavigation(second.ctx.micro, {
      namespace: 'blog',
      revision: 1,
      entries: [
        { id: 'drafts', title: '草稿', order: 30, children: [{ id: 'draft', title: 'Drafts', path: 'drafts' }] },
        {
          id: 'content',
          title: '内容',
          order: 20,
          children: [
            { id: 'recent', title: 'Recent', path: 'moderation/recent', order: 20 },
            { id: 'queue', title: 'Queue', path, order: 10 },
          ],
        },
        { id: 'projects', title: 'Playground', path: 'playground', order: 10 },
      ],
    })
    await registerAdminNavigation(second.ctx.micro, {
      namespace: 'archive',
      revision: 1,
      entries: [
        { id: 'content', title: '内容', order: 40, children: [{ id: 'queue', title: 'Archived', path: 'queue' }] },
      ],
    })
    try {
      const overview = await fetch(origin + overviewPath, { headers: adminHeaders })
      const html = await overview.text()
      assert.match(html, /data-slot="collapsible-trigger"/u)
      assert.equal(html.match(/>内容<\/span>/gu)?.length, 2)
      assert.doesNotMatch(html, /导航示例/u)
      assert.match(html, /href="\/control\/blog\/moderation\/queue"/u)
      assert.match(html, /data-slot="sidebar-menu-sub"/u)
      assert.match(html, /href="\/control\/blog\/playground"/u)
      assert.match(html, />Playground<\/span>[\s\S]*>Queue<\/span>[\s\S]*>Recent<\/span>[\s\S]*>草稿<\/span>/u)
      assert.match(html, /aria-expanded="false"[^>]*>[\s\S]*?>草稿<\/span>/u)
      assert.doesNotMatch(html, /href="\/control\/blog\/drafts"/u)
      assert.doesNotMatch(html, /href="\/control\/archive\/queue"/u)
      const requestTarget = `/control/blog/${path}?tag=a&tag=b`
      role = 0
      try {
        const previous = received
        const blocked = await fetch(origin + requestTarget, { headers: adminHeaders })
        assert.equal(blocked.status, 403)
        assert.doesNotMatch(
          await blocked.text(),
          /href="\/control\/blog\/moderation\/queue"|sidebar-inset|>Queue<|>Playground</u,
        )
        assert.equal(received, previous)
        role = 1
        await expectAdminError(probe, requestTarget, 403, '没有访问权限')
        assert.equal(received?.requestTarget, requestTarget)
        const denied = await fetch(origin + requestTarget, { headers: adminHeaders })
        const deniedHtml = await denied.text()
        assert.match(deniedHtml, /href="\/control\/blog\/moderation\/queue"/u)
        assert.doesNotMatch(deniedHtml, /首页编排/u)
      } finally {
        role = 2
      }
      const response = await fetch(origin + requestTarget, { headers: adminHeaders })
      assert.equal(response.status, 403)
      await response.text()
      assert.equal(received?.namespace, 'blog')
      assert.equal(received?.path, path)
      assert.equal(received?.requestTarget, requestTarget)
      assert.deepEqual(received?.rawQuery.tag, ['a', 'b'])
    } finally {
      await Promise.all(
        ['blog', 'archive'].map(namespace =>
          registerAdminNavigation(second.ctx.micro, { namespace, revision: 2, entries: [] }),
        ),
      )
    }
    const withdrawn = await fetch(`${origin}/control/blog/${path}`, { headers: adminHeaders })
    assert.equal(withdrawn.status, 404)
    await withdrawn.text()
  })

  await t.test('pairs a named View route with its configured browser layout entry', async () => {
    const clientEntry = '/custom-client.js'
    const configured = await startGateway('custom', {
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
    })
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
      assert.match(html, /<title>后台<\/title>/u)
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

  await t.test('preserves a native 503 when the Admin service is unavailable', async () => {
    const exited = once(admin, 'exit')
    admin.kill()
    await exited
    await expectNativeError(await fetch(origin + overviewPath, { headers: adminHeaders }), 503)
  })

  await t.test('shutdown cancels a pending Home call', { timeout: 5000 }, async probe => {
    const micro = second.ctx.micro
    let reading = false
    const request = micro.request.bind(micro)
    probe.mock.method(
      micro,
      'request',
      (service: string, method: string, data?: Uint8Array, options?: { signal?: AbortSignal }) => {
        if (service !== homeService || method !== homeResolveMethod) return request(service, method, data, options)
        reading = true
        return new Promise<Uint8Array>((_, reject) =>
          options?.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true }),
        )
      },
    )
    const disconnected = fetch(origin, { signal: AbortSignal.timeout(4000) }).then(
      response => response.body?.cancel().then(() => false),
      () => true,
    )
    for (let attempt = 0; !reading && attempt < 40; attempt++) await delay(10)
    assert.ok(reading, 'Gateway started a Home request before shutdown')
    const stopping = second.stop()
    assert.equal(await disconnected, true)
    const outcome = await Promise.race([stopping.then(() => 'stopped'), delay(700, 'waiting', { ref: false })])
    assert.equal(outcome, 'stopped')
  })
})
