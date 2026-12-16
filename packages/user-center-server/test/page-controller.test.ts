import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { decodeAuthorizationCommand, encodeAuthorizationResult, webAuthorizationMethod } from '@9z/auth-center-shared'
import {
  decodeHomResponse,
  decodeJson,
  encodeHomRequest,
  encodeJson,
  encodeViewRequest,
  findPublicHOMRpc,
  publicHOMControllers,
  publicHOMMethodsOperation,
} from '@9z/gateway-shared'
import { loadPublishedRscEntry } from '@9z/rsc-shared'
import { userCenter, userCenterUsersListPath, userScopesPath } from '@9z/user-center-shared'
import { getUserScopes } from '@9z/user-center-shared/scopes'
import { createMicroClient, type MicroClient } from '@ainess/micro'
import { RpcError, RpcPeer, RpcServer, rpcPayloadLimit } from '@ainess/rpc'
import { Context } from '@deepseek-ai/cordis'

test('the internal account lookup reads only the identity verified by Auth Center', async () => {
  await using cleanup = new AsyncDisposableStack()
  const ctx = new Context()
  cleanup.defer(() => ctx.fiber.dispose())
  const userId = 'f1da2fde-3ebf-42da-97f7-127b15c8c103'
  const cookie = 'session=verified'
  const account = { email: 'owner@example.test', nick_name: '作者', avatar_url: null }
  let failure: 'UNAVAILABLE' | 'DEADLINE_EXCEEDED' | undefined
  let profileReads = 0
  let accountExists = true
  const micro: Pick<MicroClient, 'request'> = {
    async request(service, method, data, options) {
      assert.equal(service, 'auth-center')
      assert.equal(method, webAuthorizationMethod)
      assert.ok(data && options?.signal)
      if (failure) throw new RpcError(failure, 'Authorization service fixture')
      const command = decodeAuthorizationCommand(data)
      assert.equal(command.action, 'identity')
      return encodeAuthorizationResult('identity', command.input.cookie === cookie ? { userId, authTime: 1 } : null)
    },
  }
  ctx.provide('micro', micro)
  ctx.provide('models', {
    userProfile: {
      async getAccount(input: { userId: string }, { signal }: { signal: AbortSignal }) {
        assert.deepEqual(input, { userId })
        assert.ok(signal)
        profileReads++
        return accountExists ? account : null
      },
    },
  } as unknown as Context['models'])
  const directory = new URL('../dist/controllers/', import.meta.url)
  await ctx.plugin(publicHOMControllers({ directory, inject: ['micro', 'models'] })).await()
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: ctx.microControllers })
  cleanup.defer(() => server.close())
  const client = await RpcPeer.connect(server.address)
  cleanup.defer(() => client.close())

  const payload = encodeJson({ cookie })
  assert.deepEqual(decodeJson(await client.request('users.account', payload)), account)
  assert.equal(decodeJson(await client.request('users.account', encodeJson({ cookie: 'session=expired' }))), null)
  assert.equal(profileReads, 1)
  accountExists = false
  assert.equal(decodeJson(await client.request('users.account', payload)), null)
  await assert.rejects(client.request('users.account', encodeJson({ cookie, userId })), { code: 'INVALID_ARGUMENT' })
  const methods = decodeJson(await client.request(publicHOMMethodsOperation))
  assert.ok(Array.isArray(methods) && !methods.includes('users.account'))
  for (failure of ['UNAVAILABLE', 'DEADLINE_EXCEEDED'] as const) {
    await assert.rejects(client.request('users.account', payload), { code: failure })
  }
})

test('permissions combine individually valid catalogs larger than one RPC frame', async t => {
  await using cleanup = new AsyncDisposableStack()
  const ctx = new Context()
  cleanup.defer(() => ctx.fiber.dispose())
  const userId = 'f1da2fde-3ebf-42da-97f7-127b15c8c103'
  const catalogs = ['blog', 'docs'].map(namespace => ({
    namespace,
    title: namespace,
    revision: 1,
    permissions: [
      {
        scope: `${namespace}:read`,
        title: '查看',
        description: 'a'.repeat(rpcPayloadLimit() / 2),
        risk: 'normal',
        delegable: true,
      },
    ],
  }))
  assert.ok(catalogs.every(catalog => encodeJson(catalog).length < rpcPayloadLimit()))
  const snapshot = { catalogs, version: 1, scopes: catalogs.map(item => item.permissions[0].scope) }
  ctx.provide('micro', { request: async () => encodeAuthorizationResult('identity', { userId, authTime: 1 }) })
  ctx.provide('models', {
    userScopes: { effective: async () => catalogs, inspect: async () => snapshot },
  } as unknown as Context['models'])
  const directory = new URL('../dist/controllers/', import.meta.url)
  await ctx.plugin(publicHOMControllers({ directory, inject: ['micro', 'models'] })).await()
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: ctx.microControllers })
  cleanup.defer(() => server.close())
  const micro = createMicroClient({ discovery: { pick: async () => server.address } })
  cleanup.defer(() => micro.close())
  await t.test('internal query', async () => {
    assert.deepEqual(await getUserScopes(micro, userId), catalogs)
  })
  await t.test('public admin response', async () => {
    const call = await findPublicHOMRpc(micro, { namespace: userCenter, operation: 'users.scopes' })
    assert.ok(call)
    const response = await call(
      encodeHomRequest({
        namespace: userCenter,
        method: 'GET',
        path: userScopesPath,
        requestId: 'catalog',
        requestTarget: `/-/user-center/users/scopes?userId=${userId}`,
        rawQuery: { userId: [userId] },
        headers: { cookie: ['session=verified'] },
      }),
      decodeHomResponse,
    )
    assert.equal(response.status, 200)
    assert.deepEqual(response.body, snapshot)
  })
})

test('the published users list renders account cards, management triggers and bounded page links', async () => {
  const publication = new URL('../dist/rsc-publication.json', import.meta.url)
  const view = await loadPublishedRscEntry(publication, {
    service: userCenter,
    entryId: 'admin-users',
  })
  const actorId = 'f1da2fde-3ebf-42da-97f7-127b15c8c103'
  const account = { email: 'admin@example.test', nick_name: '管理员', avatar_url: null }
  const { flight } = await view.render({
    target: view.target,
    input: {
      siteName: '测试站点',
      account,
      actorId,
      frontNavigation: [],
      navigation: [
        {
          namespace: userCenter,
          revision: 3,
          entries: [{ id: 'users', title: '用户', icon: 'users', path: userCenterUsersListPath }],
        },
      ],
      list: {
        users: [
          {
            id: actorId,
            email: account.email,
            nick_name: account.nick_name,
            avatar_url: null,
            is_admin: true,
            forbidden: false,
            created_at: '2025-02-02T10:00:00.000Z',
          },
          {
            id: '08454e4b-6542-42a7-a41f-016d18d245bd',
            email: 'member@example.test',
            nick_name: '成员',
            avatar_url: 'https://example.test/member.png',
            is_admin: false,
            forbidden: false,
            created_at: '2025-02-02T10:00:00.000Z',
          },
          {
            id: '7b753132-00d2-4608-8c59-710f2a170718',
            email: 'disabled@example.test',
            nick_name: null,
            avatar_url: null,
            is_admin: false,
            forbidden: true,
            created_at: '2025-02-02T10:00:00.000Z',
          },
        ],
        page: 2,
        total: 45,
        pageSize: 20,
      },
    },
    context: null,
  })
  const chunks: Uint8Array[] = []
  for await (const chunk of flight) chunks.push(chunk)
  const output = Buffer.concat(chunks).toString('utf8')
  assert.match(output, /用户列表/u)
  assert.match(output, /member@example\.test/u)
  assert.ok(output.includes('https://example.test/member.png'))
  assert.match(output, /"overview":"\/control\/overview"/u)
  assert.match(output, /"href":"\/control\/user-center\/users\/list"/u)
  assert.match(output, /"activePath":"\/control\/user-center\/users\/list"/u)

  const html = spawnSync(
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
      fileURLToPath(new URL(`rsc/${view.target.buildId}`, publication)),
    ],
    { cwd: new URL('../', import.meta.url), encoding: 'utf8', input: output, timeout: 5_000 },
  )
  assert.equal(html.status, 0, html.stderr)
  assert.doesNotMatch(html.stdout, /<table\b|role="switch"/u)
  assert.doesNotMatch(html.stdout, /按注册时间倒序|lucide-arrow-down-wide-narrow/u)
  assert.match(html.stdout, /aria-label="共 45 位用户"/u)
  assert.match(html.stdout, /aria-label="每页条数"/u)
  assert.match(html.stdout, /aria-label="第 2 页"/u)
  assert.match(html.stdout, /href="\/control\/user-center\/users\/list\?page=1"/u)
  assert.match(html.stdout, /href="\/control\/user-center\/users\/list\?page=3"/u)
  assert.doesNotMatch(html.stdout, /\?page=(?:0|4)\b/u)
  const cards = html.stdout.match(/<section\b[^>]*data-slot="card"[^>]*>.*?<\/section>/gsu) ?? []
  assert.equal(cards.length, 3)
  const [current, member, disabled] = cards
  assert.match(current, />我<\/span>/u)
  assert.match(current, />管理员<\/span>/u)
  assert.match(member, />成员<\/span>/u)
  assert.match(member, />普通用户<\/span>/u)
  assert.match(disabled, />未填写<\/span>/u)
  for (const [card, email, status] of [
    [current, account.email, '正常'],
    [member, 'member@example.test', '正常'],
    [disabled, 'disabled@example.test', '已禁用'],
  ] as const) {
    assert.match(card, /data-slot="avatar-fallback"[^>]*><svg\b[^>]*\blucide-user-round\b/u)
    assert.ok(card.includes(`>${email}<`))
    assert.ok(card.includes(`>${status}</span>`))
    assert.match(card, /<time\b[^>]*dateTime="2025-02-02T10:00:00.000Z"[^>]*>.*2025-02-02.*18:00.*<\/time>/iu)
    const action = card.match(/<button\b[^>]*>/u)?.[0]
    assert.ok(action?.includes(`aria-label="管理 ${email}"`))
    assert.ok(action?.includes('aria-haspopup="dialog"'))
    assert.match(card, /\blucide-settings-2\b/u)
  }
  assert.match(html.stdout, /aria-label="上一页"/u)
  assert.match(html.stdout, /aria-label="下一页"/u)
})

test('the Admin users list preserves authorization service transport failures', async () => {
  await using cleanup = new AsyncDisposableStack()
  const ctx = new Context()
  cleanup.defer(() => ctx.fiber.dispose())
  let failure: 'UNAVAILABLE' | 'DEADLINE_EXCEEDED' = 'UNAVAILABLE'
  ctx.provide('micro', {
    async request() {
      throw new RpcError(failure, 'Authorization service fixture')
    },
  })
  const directory = new URL('../dist/controllers/', import.meta.url)
  await ctx.plugin(publicHOMControllers({ directory, inject: ['micro'] })).await()
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: ctx.microControllers })
  cleanup.defer(() => server.close())
  const client = await RpcPeer.connect(server.address)
  cleanup.defer(() => client.close())
  const payload = encodeViewRequest({
    namespace: userCenter,
    requestId: 'users-list',
    method: 'GET',
    path: 'users/list',
    requestTarget: '/control/user-center/users/list',
    rawQuery: {},
    headers: { cookie: ['fixture-session=value'] },
  })
  for (failure of ['UNAVAILABLE', 'DEADLINE_EXCEEDED'] as const) {
    await assert.rejects(client.stream('view.users.list', payload).next(), { code: failure })
  }
})

test('account forms stream Flight and use their declared submission APIs', async t => {
  await using cleanup = new AsyncDisposableStack()
  const ctx = new Context()
  cleanup.defer(() => ctx.fiber.dispose())
  const view = await loadPublishedRscEntry(new URL('../dist/rsc-publication.json', import.meta.url), {
    service: userCenter,
    entryId: 'account',
  })
  ctx.provide('siteBrand', { current: { name: '订阅标题', titleSeparator: '—' } })
  ctx.provide('userCenterView', { account: view })
  ctx.provide('userCenterSettings', { verificationSecret: 'unused', passkeyOrigin: undefined })
  const directory = new URL('../dist/controllers/', import.meta.url)
  await ctx
    .plugin(publicHOMControllers({ directory, inject: ['siteBrand', 'userCenterView', 'userCenterSettings'] }))
    .await()
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: ctx.microControllers })
  cleanup.defer(() => server.close())
  const client = await RpcPeer.connect(server.address)
  cleanup.defer(() => client.close())

  const methods = decodeJson(await client.request(publicHOMMethodsOperation))
  assert.ok(Array.isArray(methods))

  assert.ok(!methods.includes('passkeys.list'))
  for (const action of ['register', 'rename', 'remove', 'login', 'verify']) {
    assert.ok(methods.includes(`passkeys.${action}`))
  }
  assert.ok(methods.includes('view.profile') && methods.includes('profile'))
  assert.ok(!methods.includes('view.complete-profile') && !methods.includes('complete-profile'))

  const pages = {
    login: '登录账号',
    register: '注册账号',
    'forgot-password': '找回密码',
  }
  for (const [path, title] of Object.entries(pages)) {
    await t.test(path, async () => {
      const operation = `view.${path}`
      assert.ok(methods.includes(operation) && methods.includes(path))
      const request = {
        namespace: userCenter,
        requestId: path,
        method: 'GET',
        path,
        requestTarget: `/user-center/${path}?returnTo=%2Ffavorites`,
        rawQuery: { returnTo: ['/favorites'] },
        headers: {},
      }
      const payload = encodeViewRequest(request)
      const stream = client.stream(operation, payload)
      const metadata = await stream.next()
      assert.equal(metadata.done, false)
      assert.deepEqual(decodeJson(metadata.value), { status: 200, title: `${title} — 订阅标题`, target: view.target })
      const chunks: Uint8Array[] = []
      for await (const chunk of stream) chunks.push(chunk)
      const output = Buffer.concat(chunks).toString('utf8')
      assert.ok(output.includes(`"page":"${path}"`))
      assert.match(output, /"siteName":"订阅标题"/u)
      assert.match(output, /"returnTo":"\/favorites"/u)

      await assert.rejects(client.request(path, payload), { code: 'NOT_FOUND' })
      const submission = await client.request(path, encodeHomRequest(request))
      assert.equal(decodeHomResponse(submission).status, 405)
    })
  }

  await t.test('login-forbidden is an HTTP 403 page without an API or account data', async () => {
    const path = 'login-forbidden'
    const operation = `view.${path}`
    assert.ok(methods.includes(operation))
    assert.ok(!methods.includes(path))
    for (const method of ['GET', 'HEAD']) {
      const stream = client.stream(
        operation,
        encodeViewRequest({
          namespace: userCenter,
          requestId: path,
          method,
          path,
          requestTarget: `/user-center/${path}?returnTo=private-email%40example.test`,
          rawQuery: { returnTo: ['private-email@example.test'] },
          headers: {},
        }),
      )
      const metadata = await stream.next()
      assert.equal(metadata.done, false)
      assert.deepEqual(decodeJson(metadata.value), { status: 403, title: '账号已禁用 — 订阅标题', target: view.target })
      const chunks: Uint8Array[] = []
      for await (const chunk of stream) chunks.push(chunk)
      const output = Buffer.concat(chunks).toString('utf8')
      if (method === 'HEAD') {
        assert.equal(output, '')
      } else {
        assert.match(output, /"page":"login-forbidden"/u)
        assert.doesNotMatch(output, /private-email/u)
      }
    }
  })
})
