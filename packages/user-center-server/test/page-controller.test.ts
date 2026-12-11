import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeAuthorizationCommand, encodeAuthorizationResult, webAuthorizationMethod } from '@9z/auth-center-shared'
import {
  decodeHomResponse,
  decodeJson,
  encodeHomRequest,
  encodeJson,
  encodeViewRequest,
  publicHOMControllers,
  publicHOMMethodsOperation,
} from '@9z/gateway-shared'
import { loadPublishedRscEntry } from '@9z/rsc-shared'
import { userCenter } from '@9z/user-center-shared'
import type { MicroClient } from '@ainess/micro'
import { RpcError, RpcPeer, RpcServer } from '@ainess/rpc'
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

test('the published User Center users list renders with its navigation and bounded page links', async () => {
  const view = await loadPublishedRscEntry(new URL('../dist/rsc-publication.json', import.meta.url), {
    service: userCenter,
    entryId: 'admin-users',
  })
  const { flight } = await view.render({
    target: view.target,
    input: {
      navigation: [
        {
          namespace: userCenter,
          revision: 1,
          entries: [
            {
              id: 'users',
              title: '用户',
              children: [{ id: 'users-list', title: '用户列表', path: 'users/list' }],
            },
          ],
        },
      ],
      list: {
        users: [
          {
            id: '08454e4b-6542-42a7-a41f-016d18d245bd',
            email: 'member@example.test',
            nick_name: '成员',
            is_admin: false,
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
  assert.match(output, /"data-slot":"table"/u)
  assert.match(output, /"data-slot":"table-head"/u)
  assert.match(output, /"overview":"\/control\/overview"/u)
  assert.match(output, /"href":"\/control\/user-center\/users\/list"/u)
  assert.match(output, /"activePath":"\/control\/user-center\/users\/list"/u)
  assert.match(output, /"\/control\/user-center\/users\/list\?page=1"/u)
  assert.match(output, /"\/control\/user-center\/users\/list\?page=3"/u)
  assert.doesNotMatch(output, /\?page=(?:0|4)\b/u)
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

test('each account page streams Flight and has a separate submission API', async t => {
  await using cleanup = new AsyncDisposableStack()
  const ctx = new Context()
  cleanup.defer(() => ctx.fiber.dispose())
  const view = await loadPublishedRscEntry(new URL('../dist/rsc-publication.json', import.meta.url), {
    service: userCenter,
    entryId: 'account',
  })
  ctx.provide('userCenterView', view)
  const directory = new URL('../dist/controllers/', import.meta.url)
  await ctx.plugin(publicHOMControllers({ directory, inject: ['userCenterView'] })).await()
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: ctx.microControllers })
  cleanup.defer(() => server.close())
  const client = await RpcPeer.connect(server.address)
  cleanup.defer(() => client.close())

  const methods = decodeJson(await client.request(publicHOMMethodsOperation))
  assert.ok(Array.isArray(methods))

  const pages = {
    login: '登录账号',
    register: '注册账号',
    profile: '完善资料',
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
      assert.deepEqual(decodeJson(metadata.value), { status: 200, title: `${title} · 个人网站`, target: view.target })
      const chunks: Uint8Array[] = []
      for await (const chunk of stream) chunks.push(chunk)
      assert.ok(
        Buffer.concat(chunks)
          .toString('utf8')
          .includes(JSON.stringify({ page: path, returnTo: '/favorites' })),
      )

      await assert.rejects(client.request(path, payload), { code: 'NOT_FOUND' })
      const submission = await client.request(path, encodeHomRequest(request))
      assert.equal(decodeHomResponse(submission).status, 405)
    })
  }
})
