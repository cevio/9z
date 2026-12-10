import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { encodeHomRequest, encodeViewRequest } from '@9z/gateway-shared'
import { loadMicroControllers } from '@ainess/micro/controllers'
import { RpcPeer, RpcServer } from '@ainess/rpc'
import { Context } from '@deepseek-ai/cordis'

const directory = new URL('../dist/controllers/', import.meta.url)

test('the built controllers directory contains only Ainess Loader entry modules', async () => {
  const files = await readdir(directory, { withFileTypes: true, recursive: true })
  const nonEntrypoints = files
    .filter(file => file.isFile() && file.name.endsWith('.js') && !/\.(?:rpc|controller)\.js$/u.test(file.name))
    .map(file => file.name)

  assert.deepEqual(nonEntrypoints, [])
})

test('publishes the three HTTP operations under the RPC methods derived from their files', async () => {
  const files = await readdir(directory, { withFileTypes: true, recursive: true })
  const controllers = new Set(
    files
      .filter(file => file.isFile() && file.name.endsWith('.rpc.js'))
      .map(file => relative(fileURLToPath(directory), join(file.parentPath, file.name))),
  )

  for (const controller of ['start.rpc.js', 'continue.rpc.js', 'logout.rpc.js']) {
    assert.ok(controllers.has(controller), `Expected ${controller}`)
  }
  for (const obsolete of [['view', 'resolve.rpc.js'].join(sep), ['hom', 'request.rpc.js'].join(sep)]) {
    assert.ok(!controllers.has(obsolete), `Expected to remove ${obsolete}`)
  }
})

test('authorization HTTP operations reject the other Gateway ingress family as not found', async t => {
  const context = new Context()
  const methods = await loadMicroControllers(context, { directory })
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods })
  const client = await RpcPeer.connect(server.address)
  t.after(async () => {
    await client.close()
    await server.close()
    await context.fiber.dispose()
  })

  const request = { namespace: 'auth-center', requestId: 'test', rawQuery: {}, headers: {} }
  await assert.rejects(
    client.request(
      'logout',
      encodeViewRequest({ ...request, method: 'GET', path: 'logout', requestTarget: '/auth-center/logout' }),
    ),
    { code: 'NOT_FOUND' },
  )
  for (const path of ['start', 'continue']) {
    await assert.rejects(
      client.request(
        path,
        encodeHomRequest({ ...request, method: 'POST', path, requestTarget: `/-/auth-center/${path}`, body: {} }),
      ),
      { code: 'NOT_FOUND' },
    )
  }
})
