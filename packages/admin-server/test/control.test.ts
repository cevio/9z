import { siteDefaults } from '@9z/home-shared/site'
import {
  decodeFrontNavigation,
  frontNavigationPublishMethod,
  frontNavigationListMethod,
  homeLayoutReadMethod,
  type FrontNavigation,
} from '@9z/home-shared'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import {
  type AdminNavigation,
  adminNavigationListMethod,
  adminNavigationService,
  decodeAdminNavigationList,
  encodeAdminNavigation,
  encodeAdminNavigationList,
  listAdminNavigation,
  registerAdminNavigation,
} from '@9z/admin-shared'
import {
  authCenter,
  decodeAuthorizationCommand,
  encodeAuthorizationResult,
  webAuthorizationMethod,
} from '@9z/auth-center-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import {
  decodeHomResponse,
  decodeJson,
  encodeHomRequest,
  encodeJson,
  encodeViewRequest,
  listPublicHOMMethods,
  openPublicPage,
  type PageResponse,
} from '@9z/gateway-shared'
import { ConfigCenterServer } from '@ainess/config-center-server'
import { listenMicro } from '@ainess/micro'
import { RegistryServer } from '@ainess/registry-server'
import { RpcError, RpcMode, rpcPayloadLimit } from '@ainess/rpc'
import { createAdminApp } from '../dist/index.js'

test('control streams the authorized overview through its page method and shares navigation across replicas', {
  skip: spawnSync('redis-server', ['--version']).error ? 'Redis server executable is required' : false,
  timeout: 90_000,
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
  await writeFile(join(directory, 'redis.config.yaml'), `path: ${JSON.stringify(socket)}\n`)
  const config = await ConfigCenterServer.listen({ directory, registry: registry.address, host: '127.0.0.1' })
  cleanup.defer(() => config.close())
  const first = await createAdminApp(registry.address).start()
  cleanup.defer(() => first.stop())
  const { overview: shell, pageError } = first.ctx.controlShell
  assert.equal(pageError.render, shell.render)
  assert.deepEqual(pageError.target, { ...shell.target, entryId: 'page-error' })
  const second = await createAdminApp(registry.address).start()
  cleanup.defer(() => second.stop())
  const peers = await first.ctx.registryClient.discovery.list({ service: 'control' })
  assert.equal(peers.length, 2)
  assert.ok(peers.every(peer => peer.host && peer.port > 0))

  const published: FrontNavigation[] = []
  const home = await listenMicro({
    host: '127.0.0.1',
    port: 0,
    registry: first.ctx.registryClient,
    services: ['home'],
    methods: [
      {
        name: homeLayoutReadMethod,
        mode: RpcMode.Unary,
        handle: () =>
          encodeJson({
            revision: 4,
            site: { ...siteDefaults, name: '测试站点' },
            blocks: [{ kind: 'paragraph', text: '已保存的文案' }],
          }),
      },
      { name: frontNavigationListMethod, mode: RpcMode.Unary, handle: () => encodeJson(published.slice(-1)) },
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
  cleanup.defer(() => home.close())
  const publicationDeadline = Date.now() + 5_000
  while (published.length < 2 && Date.now() < publicationDeadline) await delay(25)
  assert.equal(published.length, 2)
  assert.deepEqual(published[0], published[1])
  assert.deepEqual(published[0], {
    namespace: 'control',
    revision: 2,
    entries: [{ id: 'control', title: '后台', path: 'overview' }],
  })

  const userId = randomUUID()
  const verifiedCookie = 'unrelated=1; session=verified-test'
  const auth = await listenMicro({
    host: '127.0.0.1',
    port: 0,
    registry: first.ctx.registryClient,
    services: [authCenter],
    methods: [
      {
        name: webAuthorizationMethod,
        mode: RpcMode.Unary,
        handle({ data }) {
          const command = decodeAuthorizationCommand(data)
          assert.equal(command.action, 'identity')
          return encodeAuthorizationResult(
            'identity',
            command.input.cookie === verifiedCookie ? { userId, authTime: Date.now() } : null,
          )
        },
      },
    ],
  })
  cleanup.defer(() => auth.close())
  let level = 1
  let roleUnavailable = false
  let roleReads = 0
  let accountAvailable = true
  const account = {
    nick_name: '管理员示例',
    email: 'admin@example.com',
    avatar_url: 'https://example.com/avatar.png',
  }
  const users = await listenMicro({
    host: '127.0.0.1',
    port: 0,
    registry: first.ctx.registryClient,
    services: ['user-center'],
    methods: [
      {
        name: 'users.access-level',
        mode: RpcMode.Unary,
        handle({ data }) {
          assert.deepEqual(decodeJson(data), { userId })
          roleReads++
          if (roleUnavailable) throw new RpcError('UNAVAILABLE', 'Admin role dependency unavailable')
          return encodeJson(level)
        },
      },
      {
        name: 'users.account',
        mode: RpcMode.Unary,
        handle({ data }) {
          assert.deepEqual(decodeJson(data), { cookie: verifiedCookie })
          return encodeJson(accountAvailable ? account : null)
        },
      },
    ],
  })
  cleanup.defer(() => users.close())

  const overviewInput = {
    requestId: 'test',
    namespace: 'control',
    method: 'GET',
    path: 'overview',
    requestTarget: '/control/overview?tag=a&tag=b',
    rawQuery: { tag: ['a', 'b'] },
    headers: {},
  }
  const overviewRequest = encodeViewRequest(overviewInput)
  const requestOverview = (cookie = ['unrelated=1', 'session=verified-test'], method = 'GET') =>
    openPublicPage(
      second.ctx.micro,
      { namespace: 'control', operation: 'view.overview' },
      encodeViewRequest({
        ...overviewInput,
        method,
        headers: { cookie },
      }),
    )
  assert.deepEqual(await listPublicHOMMethods(second.ctx.micro, 'control'), [
    'overview',
    'view.$scope',
    'view.overview',
  ])
  await assert.rejects(second.ctx.micro.request('control', 'view.resolve', overviewRequest), { code: 'NOT_FOUND' })
  const methodReply = await second.ctx.micro.request('control', 'overview', encodeHomRequest(overviewInput))
  assert.equal(decodeHomResponse(methodReply).status, 405)
  await assert.rejects(second.ctx.micro.stream('control', 'rsc.render', overviewRequest).next(), { code: 'NOT_FOUND' })
  const signIn = {
    status: 302,
    location: authStartLocation(AuthorizationScene.Web, overviewInput.requestTarget),
    headers: { 'cache-control': ['no-store'] },
  }
  assert.deepEqual(await requestOverview([]), signIn)
  assert.deepEqual(await requestOverview(['session=expired']), signIn)
  assert.equal(roleReads, 0)

  const renderFlight = async (result: PageResponse) => {
    assert.ok('stream' in result, 'Expected a page stream')
    const { stream } = result
    const chunks: Uint8Array[] = []
    try {
      for await (const chunk of stream.flight) chunks.push(chunk)
    } finally {
      await stream.close()
    }
    return Buffer.concat(chunks).toString()
  }
  const forbidden = await requestOverview()
  assert.equal(forbidden.status, 403)
  assert.ok('target' in forbidden)
  assert.deepEqual(
    { moduleId: forbidden.target.moduleId, entryId: forbidden.target.entryId },
    { moduleId: 'control', entryId: 'page-error' },
  )
  const forbiddenBody = await renderFlight(forbidden)
  assert.match(forbiddenBody, /没有访问权限/u)
  assert.match(forbiddenBody, /管理员示例/u)
  assert.match(forbiddenBody, /control\/overview/u)
  assert.doesNotMatch(forbiddenBody, /"contributions"|"layout"/u)
  assert.match(forbiddenBody, /"section",null,\{"data-slot":"card"[^\n]+"aria-labelledby":"error-title"/u)
  assert.match(forbiddenBody, /"data-slot":"card-content"/u)
  assert.equal(roleReads, 1)

  const forbiddenHead = await requestOverview(undefined, 'HEAD')
  assert.equal(forbiddenHead.status, 403)
  assert.equal(await renderFlight(forbiddenHead), '')

  const wrongPath = await openPublicPage(
    second.ctx.micro,
    { namespace: 'control', operation: 'view.overview' },
    encodeViewRequest({
      ...overviewInput,
      path: 'example/list',
      requestTarget: '/control/example/list',
      headers: { cookie: [verifiedCookie] },
    }),
  )
  const deniedBody = await renderFlight(wrongPath)
  assert.equal(wrongPath.status, 404)
  assert.doesNotMatch(deniedBody, /"contributions"|"layout"/u)

  roleUnavailable = true
  const unavailable = await requestOverview()
  assert.equal(unavailable.status, 503)
  const unavailableBody = await renderFlight(unavailable)
  assert.match(unavailableBody, /服务暂时不可用/u)
  assert.doesNotMatch(unavailableBody, /Admin role dependency unavailable/u)
  roleUnavailable = false

  level = 2
  assert.deepEqual(decodeAdminNavigationList(await second.ctx.micro.request('control', 'navigation.list')), [])
  await assert.rejects(
    second.ctx.micro.request(
      'control',
      'navigation.list',
      encodeViewRequest({ ...overviewInput, path: 'navigation/list', requestTarget: '/control/navigation/list' }),
    ),
    { code: 'NOT_FOUND' },
  )
  await assert.rejects(second.ctx.micro.request('control', '~.navigation.list'), { code: 'NOT_FOUND' })
  const overview = await requestOverview()
  assert.equal(overview.status, 200)
  assert.ok('target' in overview)
  assert.equal(overview.title, '后台')
  assert.equal(overview.target.entryId, 'shell')
  const publicationFile = new URL('../dist/rsc-publication.json', import.meta.url)
  const publication = await readFile(publicationFile, 'utf8')
  assert.deepEqual(JSON.parse(publication), { service: 'control', directory: `rsc/${overview.target.buildId}` })
  const overviewFlight = await renderFlight(overview)
  assert.match(overviewFlight, /"overview":"\/control\/overview"/u)
  assert.match(overviewFlight, /管理员示例/u)
  assert.match(overviewFlight, /admin@example\.com/u)
  assert.match(overviewFlight, /https:\/\/example\.com\/avatar\.png/u)
  const renderHtml = (flight: string) =>
    spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { createRscClientModuleLoader } from '@ainess/rsc/flight/modules'
       import { createRscSsrDecoder } from '@ainess/rsc/flight/ssr'
       import { loadRscSsrBuild } from '@ainess/rsc/modules'
       import { renderToPipeableStream } from 'react-dom/server'

       const build = await loadRscSsrBuild(process.argv[1])
       const decode = createRscSsrDecoder(createRscClientModuleLoader([build]))
       const stream = renderToPipeableStream(await decode(process.stdin), {
         onAllReady() { stream.pipe(process.stdout) },
         onShellError(error) { throw error },
       })`,
        fileURLToPath(new URL(`rsc/${overview.target.buildId}`, publicationFile)),
      ],
      { cwd: new URL('../', import.meta.url), encoding: 'utf8', input: flight, timeout: 5_000 },
    )
  const overviewHtml = renderHtml(overviewFlight)
  assert.equal(overviewHtml.status, 0, overviewHtml.stderr)
  assert.match(overviewHtml.stdout, /data-site-layout="control"/u)
  assert.match(overviewHtml.stdout, /data-slot="sidebar-gap"/u)
  assert.match(overviewHtml.stdout, /data-slot="sidebar-inner"/u)
  assert.match(overviewHtml.stdout, /<a\b(?=[^>]*aria-current="page")[^>]*href="\/control\/overview"/u)
  assert.doesNotMatch(overviewHtml.stdout, /导航示例|data-slot="sidebar-menu-sub-button"/u)
  assert.match(overviewHtml.stdout, /data-slot="breadcrumb-page"[^>]*>编排</u)
  assert.match(overviewHtml.stdout, /data-slot="sidebar-group-label"[^>]*>后台</u)
  assert.match(overviewHtml.stdout, /href="\/control\/overview"[^>]*><svg\b[^>]*\blucide-panels-top-left\b/u)
  assert.match(overviewHtml.stdout, /<\/svg><span>编排<\/span><\/a>/u)
  assert.match(overviewHtml.stdout, /aria-label="账户菜单"/u)
  assert.match(overviewHtml.stdout, />管理员示例<\//u)
  assert.match(overviewHtml.stdout, /data-slot="avatar-fallback"[^>]*><svg\b[^>]*\blucide-user-round\b/u)
  assert.match(overviewHtml.stdout, />admin@example\.com<\//u)
  assert.match(overviewHtml.stdout, /<main\b[^>]*data-slot="sidebar-inset"/u)
  assert.match(overviewHtml.stdout, /首页编排/u)
  assert.match(overviewHtml.stdout, /已保存的文案/u)
  assert.match(overviewHtml.stdout, /添加内容/u)
  assert.match(overviewHtml.stdout, /已保存/u)
  assert.match(overviewHtml.stdout, /aria-label="首页画布"/u)
  assert.doesNotMatch(overviewHtml.stdout, /查看首页|保存更改/u)
  level = 0
  const revoked = await requestOverview()
  assert.equal(revoked.status, 403)
  const noShell = await renderFlight(revoked)
  assert.match(noShell, /没有访问权限/u)
  assert.doesNotMatch(noShell, /管理员示例|control\/overview/u)
  level = 2
  accountAvailable = false
  assert.deepEqual(await requestOverview(), signIn)
  accountAvailable = true

  const unicodeSnapshot = {
    namespace: 'blog',
    revision: 0,
    entries: [{ id: 'posts', title: String.fromCharCode(0xd800), path: 'posts' }],
  }
  await first.ctx.micro.request('control', 'navigation.publish', encodeAdminNavigation(unicodeSnapshot))
  assert.deepEqual(await listAdminNavigation(second.ctx.micro), [unicodeSnapshot])
  await registerAdminNavigation(second.ctx.micro, unicodeSnapshot)
  assert.deepEqual(await listAdminNavigation(first.ctx.micro), [unicodeSnapshot])
  const withdrawnUnicode = { ...unicodeSnapshot, revision: 1, entries: [] }
  await registerAdminNavigation(first.ctx.micro, withdrawnUnicode)
  assert.deepEqual(await listAdminNavigation(second.ctx.micro), [withdrawnUnicode])

  const snapshot: AdminNavigation = {
    namespace: 'blog',
    revision: 2,
    entries: [
      { id: 'posts', title: 'Posts', path: 'posts', icon: 'layout-grid' },
      { id: 'site', title: 'Site', path: 'site' },
      { id: 'other', title: 'Other', path: 'other', icon: 'constructor' },
      {
        id: 'people',
        title: 'People',
        icon: 'users',
        children: [{ id: 'directory', title: 'Directory', path: 'directory' }],
      },
      {
        id: 'zz-archive',
        title: 'Archive',
        icon: 'unavailable',
        children: [{ id: 'old-posts', title: 'Old posts', path: 'old-posts' }],
      },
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

  const artifacts = await mkdtemp(fileURLToPath(new URL('../dist/shell-test-', import.meta.url)))
  cleanup.defer(() => rm(artifacts, { recursive: true, force: true }))
  const shellDirectory = join(artifacts, 'shell')
  const buildScript = fileURLToPath(new URL('../scripts/build-shell.ts', import.meta.url))
  const built = spawnSync(process.execPath, [buildScript, 'example', shellDirectory], { encoding: 'utf-8' })
  assert.equal(built.status, 0, built.stderr)
  assert.equal(await readFile(publicationFile, 'utf8'), publication)
  const page = await requestOverview()
  assert.equal(page.status, 200)
  assert.deepEqual(page.target, overview.target)
  const flight = await renderFlight(page)
  assert.match(flight, /"href":"\/control\/blog\/posts"/u)
  const html = renderHtml(flight)
  assert.equal(html.status, 0, html.stderr)
  assert.match(html.stdout, /<a\b[^>]*href="\/control\/blog\/posts"[^>]*><svg\b[^>]*\blucide-layout-grid\b/u)
  assert.match(html.stdout, /<a\b[^>]*href="\/control\/blog\/site"[^>]*><svg\b[^>]*\blucide-frame\b/u)
  assert.match(html.stdout, /<a\b[^>]*href="\/control\/blog\/other"[^>]*><svg\b[^>]*\blucide-frame\b/u)
  assert.match(html.stdout, /<svg\b[^>]*\blucide-users\b[^>]*>(?:(?!<\/svg>).)*<\/svg><span>People<\/span>/su)
  assert.match(html.stdout, /<svg\b[^>]*\blucide-file-text\b[^>]*>(?:(?!<\/svg>).)*<\/svg><span>Archive<\/span>/su)
  assert.match(html.stdout, /<a\b[^>]*href="\/control\/blog\/directory"[^>]*><span>Directory<\/span><\/a>/u)

  await registerAdminNavigation(first.ctx.micro, { ...snapshot, revision: 3, entries: [] })
  assert.deepEqual(await listAdminNavigation(second.ctx.micro), [{ ...snapshot, revision: 3, entries: [] }])
  assert.doesNotMatch(await renderFlight(await requestOverview()), /"href":"\/control\/blog\/posts"/u)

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
  const fullOverview = await requestOverview()
  assert.equal(fullOverview.status, 200)
  assert.match(await renderFlight(fullOverview), /"href":"\/control\/capacity-a\/posts"/u)

  const entry = boundary.entries[0]
  await registerAdminNavigation(first.ctx.micro, {
    ...boundary,
    revision: 2,
    entries: [{ ...entry, title: `${entry.title}b` }],
  })
  await assert.rejects(listAdminNavigation(second.ctx.micro), { code: 'RESOURCE_EXHAUSTED' })
})
