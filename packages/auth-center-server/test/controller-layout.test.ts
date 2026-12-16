import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  decodeJson,
  encodeHomRequest,
  encodeViewRequest,
  openPublicPage,
  publicHOMControllers,
  publicHOMMethodsOperation,
} from '@9z/gateway-shared'
import { defineService } from '@ainess/framework'
import { RpcPeer, RpcServer } from '@ainess/rpc'
import { Context } from '@deepseek-ai/cordis'
import { createAuthorizationStarts } from '../dist/http/authorization-start.js'
import continuationView from '../dist/services/continuation-view.service.js'
import { type WebAuthorizationInput, webAuthorizationMethod } from '@9z/auth-center-shared'

const directory = new URL('../dist/controllers/', import.meta.url)

test('the authorization server exports the application and the shared package exports the contract', () => {
  assert.throws(() => import.meta.resolve('@9z/auth-center-server/protocol'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
  assert.throws(() => import.meta.resolve('@9z/auth-center-server/scene'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
})

test('the built controllers directory contains only Ainess Loader entry modules', async () => {
  const files = await readdir(directory, { withFileTypes: true, recursive: true })
  const nonEntrypoints = files
    .filter(file => file.isFile() && file.name.endsWith('.js') && !/\.(?:rpc|controller|rsc)\.js$/u.test(file.name))
    .map(file => file.name)

  assert.deepEqual(nonEntrypoints, [])
})

test('publishes authorization pages and the logout API from their file types', async () => {
  const files = await readdir(directory, { withFileTypes: true, recursive: true })
  const controllers = new Set(
    files
      .filter(file => file.isFile() && /\.(?:rpc|rsc)\.js$/u.test(file.name))
      .map(file => relative(fileURLToPath(directory), join(file.parentPath, file.name))),
  )

  for (const controller of ['start.rsc.js', 'continue.rsc.js', 'logout.rpc.js']) {
    assert.ok(controllers.has(controller), `Expected ${controller}`)
  }
  for (const obsolete of [
    'start.rpc.js',
    'continue.rpc.js',
    ['rsc', 'render.rpc.js'].join(sep),
    ['rsc', 'artifact', 'describe.rpc.js'].join(sep),
    ['rsc', 'artifact', 'pull.rpc.js'].join(sep),
    ['mcp', 'oauth.rpc.js'].join(sep),
    ['view', 'resolve.rpc.js'].join(sep),
    ['hom', 'request.rpc.js'].join(sep),
  ]) {
    assert.ok(!controllers.has(obsolete), `Expected to remove ${obsolete}`)
  }
})

test('authorization pages stream directly and keep their ingress separate from logout', async t => {
  const context = new Context()
  await createAuthorizationStarts({ test: async () => ({ status: 302, location: '/tested' }) })
    .mount(context)
    .await()
  await defineService('models', {
    setup: () => ({
      webAuthorization: {
        resolveContinuation({ scene, cookie, params }: WebAuthorizationInput<'check'>) {
          assert.equal(scene, 'web')
          assert.deepEqual(params, { returnTo: '/tested' })
          return cookie === 'unrelated=1; session=fixture'
            ? { kind: 'ready', view: { href: '/tested' } }
            : { kind: 'login_required', params: { returnTo: '/tested' } }
        },
      },
    }),
  })
    .mount(context)
    .await()
  context.provide('siteBrand', { current: { name: '测试站点', titleSeparator: '·' } })
  await continuationView.mount(context).await()
  await context
    .plugin(
      publicHOMControllers({ directory, inject: ['siteBrand', 'authorizationStarts', 'continuationView', 'models'] }),
    )
    .await()
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: context.microControllers })
  const client = await RpcPeer.connect(server.address)
  t.after(async () => {
    await client.close()
    await server.close()
    await context.fiber.dispose()
  })

  const request = { namespace: 'auth-center', requestId: 'test', rawQuery: {}, headers: {} }
  const micro = {
    request: (_namespace: string, operation: string, data?: Uint8Array) => client.request(operation, data),
    stream: (_namespace: string, operation: string, data?: Uint8Array) => client.stream(operation, data),
  }
  assert.deepEqual(decodeJson(await client.request(publicHOMMethodsOperation)), [
    'logout',
    'view.continue',
    'view.start',
  ])
  const start = (scene: string) =>
    openPublicPage(
      micro,
      { namespace: request.namespace, operation: 'view.start' },
      encodeViewRequest({
        ...request,
        method: 'GET',
        path: 'start',
        requestTarget: '/auth-center/start',
        rawQuery: { scene: [scene] },
      }),
    )
  assert.deepEqual(await start('test'), { status: 302, location: '/tested' })
  assert.deepEqual(await start('unconfigured'), { status: 400 })
  const resume = (cookie?: string[]) =>
    openPublicPage(
      micro,
      { namespace: request.namespace, operation: 'view.continue' },
      encodeViewRequest({
        ...request,
        method: 'GET',
        path: 'continue',
        requestTarget: '/auth-center/continue?returnTo=%2Ftested',
        rawQuery: { returnTo: ['/tested'] },
        headers: cookie ? { cookie } : {},
      }),
    )
  assert.deepEqual(await resume(), {
    status: 302,
    location: '/auth-center/start?scene=web&returnTo=%2Ftested',
    headers: { 'cache-control': ['no-store'] },
  })
  const continuation = await resume(['unrelated=1', 'session=fixture'])
  assert.equal(continuation.status, 200)
  assert.ok('stream' in continuation)
  assert.equal(continuation.target.entryId, 'continue')
  const chunks = []
  for await (const chunk of continuation.stream.flight) chunks.push(chunk)
  assert.match(Buffer.concat(chunks).toString('utf8'), /"href":"\/tested"/u)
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
      client
        .stream(
          `view.${path}`,
          encodeHomRequest({ ...request, method: 'POST', path, requestTarget: `/auth-center/${path}`, body: {} }),
        )
        .next(),
      { code: 'NOT_FOUND' },
    )
  }
})
