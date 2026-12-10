import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  decodeJson,
  decodeViewResolution,
  encodeHomRequest,
  encodeViewRequest,
  publicHOMControllers,
  publicHOMMethodsOperation,
} from '@9z/gateway-shared'
import { RpcPeer, RpcServer } from '@ainess/rpc'
import { Context } from '@deepseek-ai/cordis'
import { createAuthorizationStarts } from '../dist/http/authorization-start.js'
import { webAuthorizationMethod } from '@9z/auth-center-shared'

const directory = new URL('../dist/controllers/', import.meta.url)

test('the authorization server exports the application and the shared package exports the contract', () => {
  assert.throws(() => import.meta.resolve('@9z/auth-center-server/protocol'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
  assert.throws(() => import.meta.resolve('@9z/auth-center-server/scene'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
})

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

test('authorization HTTP operations reject the other Gateway ingress kind independently of the original URL', async t => {
  const context = new Context()
  await createAuthorizationStarts({ test: async () => ({ status: 302, location: '/tested' }) })
    .mount(context)
    .await()
  await context.plugin(publicHOMControllers({ directory, inject: ['authorizationStarts'] })).await()
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: context.microControllers })
  const client = await RpcPeer.connect(server.address)
  t.after(async () => {
    await client.close()
    await server.close()
    await context.fiber.dispose()
  })

  const request = { namespace: 'auth-center', requestId: 'test', rawQuery: {}, headers: {} }
  assert.deepEqual(decodeJson(await client.request(publicHOMMethodsOperation)), ['continue', 'logout', 'start'])
  const start = async (scene: string) =>
    decodeViewResolution(
      await client.request(
        'start',
        encodeViewRequest({
          ...request,
          method: 'GET',
          path: 'start',
          requestTarget: '/auth-center/start',
          rawQuery: { scene: [scene] },
        }),
      ),
    )
  assert.deepEqual(await start('test'), { status: 302, location: '/tested' })
  assert.deepEqual(await start('unconfigured'), { status: 400 })
  await assert.rejects(
    client.request(
      webAuthorizationMethod,
      encodeHomRequest({ ...request, method: 'POST', path: 'authorization/web', requestTarget: '/-/auth-center/web' }),
    ),
    { code: 'NOT_FOUND' },
  )
  await assert.rejects(
    client.request(
      'logout',
      encodeViewRequest({ ...request, method: 'GET', path: 'logout', requestTarget: '/-/auth-center/logout' }),
    ),
    { code: 'NOT_FOUND' },
  )
  for (const path of ['start', 'continue']) {
    await assert.rejects(
      client.request(
        path,
        encodeHomRequest({ ...request, method: 'POST', path, requestTarget: `/auth-center/${path}`, body: {} }),
      ),
      { code: 'NOT_FOUND' },
    )
  }
})
