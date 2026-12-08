import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import {
  adminNavigationListMethod,
  adminNavigationService,
  encodeAdminNavigationList,
  listAdminNavigation,
  registerAdminNavigation,
} from '@9z/admin-shared'
import {
  adminViewResolveMethod,
  decodeFrontNavigation,
  decodeViewRequest,
  decodeViewResolution,
  encodeViewRequest,
  encodeViewResolution,
  frontNavigationPublishMethod,
  viewResolveMethod,
  type FrontNavigation,
  type ViewRequest,
  type ViewSlot,
} from '@9z/gateway-shared'
import { ConfigCenterServer } from '@ainess/config-center-server'
import { listenMicro } from '@ainess/micro'
import { RegistryServer } from '@ainess/registry-server'
import { RpcMode, rpcPayloadLimit } from '@ainess/rpc'
import { createMicroRscRenderer } from '@ainess/rsc/micro'
import { createAdminApp } from '../dist/index.js'

test('control uses its built shell, shares navigation, and keeps delegation within its owner', {
  skip: spawnSync('redis-server', ['--version']).error ? 'Redis server executable is required' : false,
  timeout: 15_000,
}, async t => {
  const cleanup = new AsyncDisposableStack()
  t.after(() => cleanup.disposeAsync())
  const directory = await mkdtemp('/tmp/pw-control-')
  cleanup.defer(() => rm(directory, { recursive: true, force: true }))
  const socket = join(directory, 'redis.sock')
  const redis = spawn(
    'redis-server',
    ['--port', '0', '--unixsocket', socket, '--save', '', '--appendonly', 'no', '--dir', directory],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  cleanup.defer(async () => {
    if (redis.exitCode === null && redis.signalCode === null) {
      const exited = once(redis, 'exit')
      redis.kill('SIGTERM')
      await exited
    }
  })
  await new Promise<void>((resolve, reject) => {
    redis.once('error', reject)
    redis.once('exit', code => reject(new Error(`Redis exited before listening: ${code}`)))
    redis.stdout.setEncoding('utf8').on('data', (line: string) => {
      if (line.includes('ready to accept connections')) resolve()
    })
  })

  const registry = await RegistryServer.listen({ host: '127.0.0.1', port: 0 })
  cleanup.defer(() => registry.close())
  await writeFile(
    join(directory, 'control.config.yaml'),
    JSON.stringify({ web: { shellDirectory: join(directory, 'retired-shell') } }),
  )
  await writeFile(join(directory, 'redis.config.yaml'), `path: ${JSON.stringify(socket)}\n`)
  const config = await ConfigCenterServer.listen({ directory, registry: registry.address, host: '127.0.0.1' })
  cleanup.defer(() => config.close())
  const first = await createAdminApp(registry.address).start()
  cleanup.defer(() => first.stop())
  const second = await createAdminApp(registry.address).start()
  cleanup.defer(() => second.stop())
  const peers = await first.ctx.registryClient.discovery.list({ service: 'control' })
  assert.equal(peers.length, 2)
  assert.ok(peers.every(peer => peer.host && peer.port > 0))

  const published: FrontNavigation[] = []
  const gateway = await listenMicro({
    host: '127.0.0.1',
    port: 0,
    registry: first.ctx.registryClient,
    services: ['gateway'],
    methods: [
      {
        name: frontNavigationPublishMethod,
        mode: RpcMode.Unary,
        handle({ data }) {
          published.push(decodeFrontNavigation(data))
          return new Uint8Array()
        },
      },
    ],
  })
  cleanup.defer(() => gateway.close())
  const publicationDeadline = Date.now() + 5_000
  while (published.length < 2 && Date.now() < publicationDeadline) await delay(25)
  assert.equal(published.length, 2)
  assert.deepEqual(published[0], published[1])
  assert.equal(published[0].namespace, 'control')
  assert.equal(published[0].entries.length, 1)
  assert.equal(published[0].entries[0].title, '后台管理')
  assert.equal(published[0].entries[0].path, 'overview')

  const calls: ViewRequest[] = []
  const target = { moduleId: 'blog-ui', buildId: 'deploy1', entryId: 'posts' }
  const blog = await listenMicro({
    host: '127.0.0.1',
    port: 0,
    registry: first.ctx.registryClient,
    services: ['blog'],
    methods: [
      {
        name: adminViewResolveMethod,
        mode: RpcMode.Unary,
        handle({ data }) {
          const request = decodeViewRequest(data)
          calls.push(request)
          if (request.path === 'malformed') return new TextEncoder().encode('{}')
          if (request.path === 'moved')
            return encodeViewResolution({
              status: 307,
              location: '/control/blog/drafts/%252f?tag=a&tag=b',
            })
          if (request.path === 'escape')
            return encodeViewResolution({
              status: 307,
              location: '/control/blog/%2e%2e/other',
            })
          if (request.path === 'external')
            return encodeViewResolution({
              status: 302,
              location: '//external.example/control/blog/drafts',
            })
          if (request.path === 'root') return encodeViewResolution({ status: 302, location: '/control/blog?tag=a' })
          if (request.path === 'root-slash')
            return encodeViewResolution({ status: 302, location: '/control/blog/?tag=a' })
          return encodeViewResolution({ status: 200, slots: [{ target, service: 'other' }] })
        },
      },
    ],
  })
  cleanup.defer(() => blog.close())

  const resolve = async (path: string) =>
    decodeViewResolution(
      await second.ctx.micro.request(
        'control',
        viewResolveMethod,
        encodeViewRequest({
          requestId: 'test',
          namespace: 'control',
          method: 'GET',
          path,
          requestTarget: `/control/${path}?tag=a&tag=b`,
          rawQuery: { tag: ['a', 'b'] },
          headers: {},
        }),
      ),
    )
  assert.deepEqual(await resolve(''), { status: 404 })
  assert.deepEqual(await resolve('blog/drafts/%252f'), { status: 404 })
  assert.equal(calls.length, 0)

  const overview = await resolve('overview')
  assert.equal(overview.status, 200)
  assert.equal(overview.title, '后台管理')
  const defaultShell = overview.slots[0]
  assert.equal(defaultShell.service, 'control')
  assert.equal(defaultShell.target.entryId, 'shell')
  const publicationFile = new URL('../dist/rsc-publication.json', import.meta.url)
  const publication = await readFile(publicationFile, 'utf8')
  assert.deepEqual(JSON.parse(publication), { service: 'control', directory: `rsc/${defaultShell.target.buildId}` })
  const renderer = createMicroRscRenderer(second.ctx.micro, { service: 'control' })
  const renderFlight = async ({ target, input }: ViewSlot) => {
    const stream = await renderer.render({ target, input: input ?? null, context: null })
    const chunks: Uint8Array[] = []
    try {
      for await (const chunk of stream.flight) chunks.push(chunk)
    } finally {
      await stream.close()
    }
    return Buffer.concat(chunks).toString()
  }
  assert.match(await renderFlight(defaultShell), /控制台/u)

  const unicodeSnapshot = {
    namespace: 'blog',
    revision: 0,
    entries: [{ id: 'posts', title: String.fromCharCode(0xd800), path: 'posts' }],
  }
  await registerAdminNavigation(first.ctx.micro, unicodeSnapshot)
  assert.deepEqual(await listAdminNavigation(second.ctx.micro), [unicodeSnapshot])
  await registerAdminNavigation(second.ctx.micro, unicodeSnapshot)
  assert.deepEqual(await listAdminNavigation(first.ctx.micro), [unicodeSnapshot])
  const withdrawnUnicode = { ...unicodeSnapshot, revision: 1, entries: [] }
  await registerAdminNavigation(first.ctx.micro, withdrawnUnicode)
  assert.deepEqual(await listAdminNavigation(second.ctx.micro), [withdrawnUnicode])

  const snapshot = {
    namespace: 'blog',
    revision: 2,
    entries: [
      { id: 'posts', title: 'Posts', path: 'posts' },
      { id: 'legacy', title: 'Legacy root', path: '' },
    ],
  }
  await registerAdminNavigation(first.ctx.micro, snapshot)
  await registerAdminNavigation(second.ctx.micro, snapshot)
  assert.deepEqual(await listAdminNavigation(second.ctx.micro), [snapshot])
  await assert.rejects(registerAdminNavigation(second.ctx.micro, { ...snapshot, revision: 1 }), {
    code: 'INVALID_ARGUMENT',
    message: 'Navigation revision is older than the current revision',
  })
  await assert.rejects(registerAdminNavigation(second.ctx.micro, { ...snapshot, entries: [] }), {
    code: 'INVALID_ARGUMENT',
    message: 'Navigation revision already has a different snapshot',
  })

  for (const rootPath of ['', 'blog', 'blog/']) assert.deepEqual(await resolve(rootPath), { status: 404 })
  assert.equal(calls.length, 0)
  const delegated = await resolve('blog//drafts/%252f')
  assert.equal(delegated.status, 200)
  assert.equal(delegated.slots[0].target.buildId, defaultShell.target.buildId)
  assert.deepEqual(delegated.slots.slice(1), [{ target, service: 'blog' }])
  assert.deepEqual(calls[0], {
    requestId: 'test',
    namespace: 'blog',
    method: 'GET',
    path: '/drafts/%252f',
    requestTarget: '/control/blog//drafts/%252f?tag=a&tag=b',
    rawQuery: { tag: ['a', 'b'] },
    headers: {},
  })
  assert.deepEqual(await resolve('blog/moved'), { status: 307, location: '/control/blog/drafts/%252f?tag=a&tag=b' })
  await assert.rejects(resolve('blog/malformed'), {
    code: 'INTERNAL',
    message: 'Invalid Admin View response from Micro',
  })
  await assert.rejects(resolve('blog/escape'), { code: 'INTERNAL' })
  await assert.rejects(resolve('blog/external'), { code: 'INTERNAL' })
  await assert.rejects(resolve('blog/root'), { code: 'INTERNAL' })
  await assert.rejects(resolve('blog/root-slash'), { code: 'INTERNAL' })

  const artifacts = await mkdtemp(fileURLToPath(new URL('../dist/shell-test-', import.meta.url)))
  cleanup.defer(() => rm(artifacts, { recursive: true, force: true }))
  const shellDirectory = join(artifacts, 'shell')
  const buildScript = fileURLToPath(new URL('../scripts/build-shell.ts', import.meta.url))
  const built = spawnSync(process.execPath, [buildScript, 'example', shellDirectory], { encoding: 'utf-8' })
  assert.equal(built.status, 0, built.stderr)
  assert.equal(await readFile(publicationFile, 'utf8'), publication)
  const callCount = calls.length
  for (const rootPath of ['', 'blog', 'blog/']) assert.deepEqual(await resolve(rootPath), { status: 404 })
  assert.equal(calls.length, callCount)
  const page = await resolve('blog/posts')
  assert.equal(page.status, 200)
  assert.equal(page.layout, 'control')
  assert.equal(page.slots[0].service, 'control')
  assert.deepEqual(page.slots[0].target, defaultShell.target)
  assert.deepEqual(page.slots[1], { target, service: 'blog' })
  const flight = await renderFlight(page.slots[0])
  assert.match(flight, /\/control\/blog\/posts/)
  assert.doesNotMatch(flight, /"href":"\/control(?:\/blog)?"/)

  await registerAdminNavigation(first.ctx.micro, { ...snapshot, revision: 3, entries: [] })
  assert.deepEqual(await listAdminNavigation(second.ctx.micro), [{ ...snapshot, revision: 3, entries: [] }])
  assert.deepEqual(await resolve('blog/drafts/%252f'), { status: 404 })

  const snapshots = await listAdminNavigation(second.ctx.micro)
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
  boundary.entries[0].title += 'b'.repeat(limit - encodeAdminNavigationList([...snapshots, large, boundary]).byteLength)
  await registerAdminNavigation(first.ctx.micro, large)
  await registerAdminNavigation(second.ctx.micro, boundary)
  const full = await second.ctx.micro.request(adminNavigationService, adminNavigationListMethod)
  assert.equal(full.byteLength, limit)
  const fullOverview = await resolve('overview')
  assert.equal(fullOverview.status, 200)
  assert.equal(fullOverview.slots[0].input, undefined)
  assert.match(await renderFlight(fullOverview.slots[0]), /\/control\/capacity-a\/posts/u)

  const entry = boundary.entries[0]
  await registerAdminNavigation(first.ctx.micro, {
    ...boundary,
    revision: 2,
    entries: [{ ...entry, title: `${entry.title}b` }],
  })
  await assert.rejects(listAdminNavigation(second.ctx.micro), { code: 'RESOURCE_EXHAUSTED' })
})
