import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  decodeHomResponse,
  decodeJson,
  encodeHomRequest,
  encodeViewRequest,
  publicHOMControllers,
  publicHOMMethodsOperation,
} from '@9z/gateway-shared'
import { loadPublishedRscEntry } from '@9z/rsc-shared'
import { userCenter } from '@9z/user-center-shared'
import { RpcPeer, RpcServer } from '@ainess/rpc'
import { Context } from '@deepseek-ai/cordis'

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
