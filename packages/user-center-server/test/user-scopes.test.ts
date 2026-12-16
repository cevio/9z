import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import { scopeMethod } from '@9z/user-center-shared/scopes'
import { defineService } from '@ainess/framework'
import { models } from '@ainess/model'
import { type RpcAddress, RpcMode, RpcServer } from '@ainess/rpc'
import { Context } from '@deepseek-ai/cordis'
import { DataSource } from 'typeorm'
import { userEntity } from '../dist/entities/user.js'
import { userScopeEntity } from '../dist/entities/user-scope.js'
import directory from '../dist/services/scope-directory.service.js'
import userScopes from '../dist/models/user-scopes.model.js'

async function mountDirectory(t: TestContext, list: () => Promise<RpcAddress[]>) {
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  await defineService('registryClient', { setup: () => ({ discovery: { list } }) })
    .mount(ctx)
    .await()
  await defineService('ioredis', { setup: () => ({}) })
    .mount(ctx)
    .await()
  await directory.mount(ctx).await()
  return ctx.scopeDirectory
}

test('permission directory cancellation interrupts Registry discovery before opening a provider connection', async t => {
  const scopes = await mountDirectory(t, () => new Promise(resolve => setImmediate(() => resolve([]))))
  const stop = new AbortController()
  const result = scopes.list(['demo:read'], stop.signal)
  stop.abort()
  await assert.rejects(result, { name: 'AbortError' })
})

test('permission publication reports a stalled catalog as a retryable deadline', async t => {
  const server = await RpcServer.listen({
    host: '127.0.0.1',
    port: 0,
    methods: [
      {
        name: scopeMethod,
        mode: RpcMode.Unary,
        async handle({ signal }) {
          await once(signal, 'abort')
          return new Uint8Array()
        },
      },
    ],
  })
  t.after(() => server.close())
  const scopes = await mountDirectory(t, async () => [server.address])
  const catalog = { namespace: 'demo', title: 'Demo', revision: 1, permissions: [] }
  await assert.rejects(scopes.publish(catalog, new AbortController().signal), { code: 'DEADLINE_EXCEEDED' })
})

const url = process.env.USER_CENTER_PG_TEST_URL
test('permission binding is admin-only, optimistic and independent of provider availability', {
  skip: !url,
}, async t => {
  const schema = `permissions_${randomUUID().replaceAll('-', '')}`
  const db = await new DataSource({
    type: 'postgres',
    url,
    schema,
    entities: [userEntity, userScopeEntity],
    installExtensions: false,
  }).initialize()
  t.after(async () => {
    await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
    await db.destroy()
  })
  await db.query(`CREATE SCHEMA "${schema}"`)
  await db.synchronize()
  const actorId = randomUUID(),
    userId = randomUUID()
  const users = db.getRepository(userEntity)
  await users.insert(
    [actorId, userId].map(id => ({
      id,
      email: `${id}@example.test`,
      password_hash: 'unused',
      is_admin: id === actorId,
    })),
  )
  const scope = 'blog:read'
  const catalog = {
    title: '博客',
    namespace: 'blog',
    revision: 1,
    permissions: [{ scope, title: '读', description: '文章', risk: 'normal', delegable: true }],
  }
  let online = true
  const context = new Context()
  t.after(() => context.fiber.dispose())
  await defineService('typeorm', { setup: () => db })
    .mount(context)
    .await()
  let checkLocks = false
  let failDirectory = false
  await defineService('scopeDirectory', {
    setup: () => ({
      list: async (candidates?: string[]) => {
        if (!candidates && failDirectory) throw new Error('catalog unavailable')
        if (checkLocks && candidates) {
          const available = await db.query(
            `SELECT id FROM "${schema}".users WHERE id IN ($1,$2) FOR UPDATE SKIP LOCKED`,
            [actorId, userId],
          )
          assert.equal(available.length, 2, 'remote directory lookup must not hold account locks')
        }
        return online ? [catalog] : []
      },
    }),
  })
    .mount(context)
    .await()
  await context.plugin(models).await()
  await context.models.register(userScopes).fiber.await()
  const { inspect, change, effective } = context.models.userScopes
  const args = { actorId, userId },
    options = { caller: null }
  const patch = { ...args, version: 0, add: [scope], remove: [] }
  await assert.rejects(change({ ...patch, actorId: userId }, options), { status: 403 })
  await assert.rejects(change({ ...patch, add: ['blog:unknown'] }, options), { status: 409 })
  checkLocks = true
  const results = await Promise.allSettled([change(patch, options), change(patch, options)])
  checkLocks = false
  assert.deepEqual(
    results.filter(result => result.status === 'fulfilled').map(r => r.value),
    [{ version: 1, scopes: [scope] }],
  )
  await assert.rejects(change(patch, options), { status: 409 })
  assert.deepEqual(await effective({ userId }, options), [catalog])
  const reads = t.mock.method(db.logger, 'logQuery')
  assert.deepEqual(await effective({ userId, candidates: [] }, options), [])
  assert.equal(
    reads.mock.calls.some(({ arguments: [sql] }) => sql.includes('user_scopes')),
    false,
  )
  reads.mock.restore()
  online = false
  assert.deepEqual(await effective({ userId }, options), [])
  assert.deepEqual(await inspect(args, options), { version: 1, scopes: [scope], catalogs: [] })
  online = true
  assert.deepEqual(await effective({ userId }, options), [catalog])
  await users.update(userId, { forbidden: true })
  assert.equal(await effective({ userId }, options), null)
  assert.equal(await effective({ userId, candidates: [] }, options), null)
  online = false
  failDirectory = true
  assert.deepEqual(await change({ ...args, version: 1, add: [], remove: [scope] }, options), { version: 2, scopes: [] })
  await assert.rejects(inspect(args, options), /catalog unavailable/)
  failDirectory = false
  assert.deepEqual(await inspect(args, options), { version: 2, scopes: [], catalogs: [] })
  await users.update(actorId, { is_admin: false })
  await assert.rejects(inspect(args, options), { status: 403 })
})
