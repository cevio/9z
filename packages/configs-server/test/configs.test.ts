import test from 'node:test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { RegistryServer } from '@ainess/registry-server'
import { ConfigCenterServer } from '@ainess/config-center-server'
import { encodeConfigWatchRequest, decodeConfigMessages } from '@ainess/config-center-shared'
import { defineConfigs, field, subscribeConfigs, publishConfigs } from '@9z/configs-shared'
import { createMicroClient } from '@ainess/micro'
import pg from 'pg'
import { createConfigsApp } from '@9z/configs-server'

const url = process.env.CONFIGS_PG_TEST_URL
const host = '127.0.0.1'
async function until(check: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (check()) return
    await wait(25)
  }
  assert.fail('Timed out waiting for update')
}
const reading = defineConfigs({
  namespace: 'blog',
  key: 'reading',
  definitionRevision: 1,
  title: '阅读',
  publisher: '博客',
  description: '分页',
  shared: ['size', 'enabled'],
  fields: {
    size: field.integer({ label: '每页', default: 5, options: [5, 10, 20] }),
    enabled: field.boolean({ label: '启用', default: true }),
    other: field.text({ label: '其他', default: '' }),
  },
})
const user = { ...reading, namespace: 'user-center' }
const caller = { isSuperAdmin: true, userId: randomUUID() }
test('two independent config instances deliver only committed changes and recover missed notifications', {
  skip: !url,
  timeout: 45000,
}, async t => {
  const cleanup = new AsyncDisposableStack()
  t.after(() => cleanup.disposeAsync())
  const schema = `cfg_${randomUUID().replaceAll('-', '')}`
  const db = new pg.Client({ connectionString: url })
  await db.connect()
  cleanup.defer(() => db.end())
  await db.query(`CREATE SCHEMA ${schema}`)
  cleanup.defer(async () => {
    await db.query(`DROP SCHEMA ${schema} CASCADE`)
  })
  const directory = await mkdtemp(join(tmpdir(), '9z-configs-test-'))
  cleanup.defer(() => rm(directory, { recursive: true, force: true }))
  await writeFile(join(directory, 'typeorm.config.yaml'), JSON.stringify({ url, schema, synchronize: true }))
  const registry = await RegistryServer.listen({ host, port: 0 })
  cleanup.defer(() => registry.close())
  const center = await ConfigCenterServer.listen({ directory, registry: registry.address, host, port: 0 })
  cleanup.defer(() => center.close())
  const start = async () => {
    const app = await createConfigsApp(registry.address).start()
    cleanup.defer(() => app.stop())
    return app
  }
  const a = await start()
  const [primary] = await a.ctx.registryClient.discovery.list({ service: 'configs' })
  const b = await start()
  const first = a.ctx.models.configDirectory
  const second = b.ctx.models.configDirectory
  const lifetime = new AbortController()
  const signal = lifetime.signal
  await assert.rejects(publishConfigs(a.ctx.micro, reading, { signal }), { code: 'UNAVAILABLE' })
  for (const def of [reading, user]) {
    assert.equal(await first.register(def, { caller: null }), true)
    assert.equal(await second.register(def, { caller: null }), true)
  }
  assert.equal(await first.register({ ...reading, title: '冲突' }, { caller: null }), false)
  await assert.rejects(first.list(null, { caller: { ...caller, isSuperAdmin: false } }), { code: 'INVALID_ARGUMENT' })
  // Subscribers can start before a different service publishes its definition.
  const pending = { ...reading, namespace: 'notes' }
  const received: number[] = []
  const cold = new AbortController()
  const coldStart = subscribeConfigs(a.ctx.micro, pending, {
    signal: cold.signal,
    fields: ['size'],
    async onChange(value) {
      received.push(value.size)
      if (received.length === 1) await wait(180)
    },
  }).catch((error: unknown) => error)
  cleanup.defer(async () => {
    cold.abort()
    await coldStart
  })
  await wait(110)
  assert.equal(await second.register(pending, { caller: null }), true)
  await until(() => received.length === 1)
  assert.deepEqual(
    await first.save(
      {
        namespace: pending.namespace,
        key: pending.key,
        revision: 0,
        definitionRevision: 1,
        values: { size: 20, enabled: true, other: '' },
      },
      { caller },
    ),
    { revision: 1 },
  )
  await until(() => received.length === 2)
  cold.abort()
  assert.equal(await coldStart, undefined)
  assert.deepEqual(received, [5, 20])
  const addresses = await a.ctx.registryClient.discovery.list({ service: 'configs' })
  assert.equal(addresses.length, 2)
  const clients = addresses.map(address =>
    createMicroClient({
      discovery: {
        async pick() {
          return address
        },
      },
    }),
  )
  for (const client of clients) cleanup.defer(() => client.close())
  await t.test('an unpublished group stays on the same stream until another instance registers it', async t => {
    const definition = { ...reading, namespace: 'waiting' }
    const data = encodeConfigWatchRequest({
      subscriptions: [{ namespace: definition.namespace, paths: [[definition.key, 'size']] }],
    })
    const client = clients[addresses.findIndex(address => address.port === primary.port)]
    const stream = client.stream('configs', 'config.watch', data, { signal: AbortSignal.timeout(3000) })
    const messages = decodeConfigMessages(stream)
    t.after(async () => {
      await messages.return(undefined)
    })
    assert.deepEqual((await messages.next()).value, { type: 'heartbeat' })
    assert.equal(await second.register(definition, { caller: null }), true)
    assert.deepEqual((await messages.next()).value, {
      type: 'snapshot',
      epoch: '1',
      revision: 0,
      configs: [{ namespace: definition.namespace, values: [{ path: [definition.key, 'size'], value: 5 }] }],
    })
  })
  for (const paths of [
    [['reading']],
    [['reading', 'other']],
    [
      ['reading', 'enabled'],
      ['other', 'size'],
    ],
  ]) {
    const data = encodeConfigWatchRequest({ subscriptions: [{ namespace: 'blog', paths }] })
    const stream = clients[0].stream('configs', 'config.watch', data)
    await assert.rejects(decodeConfigMessages(stream).next(), { code: 'INVALID_ARGUMENT' })
  }
  const values = [[] as number[], [] as number[]]
  const subscriptions = clients.map((client, i) =>
    subscribeConfigs(client, reading, {
      fields: ['size'],
      signal,
      onChange(next) {
        values[i].push(next.size)
      },
    }),
  )
  cleanup.defer(async () => {
    lifetime.abort()
    await Promise.all(subscriptions)
  })
  await until(() => values.every(v => v.length === 1))
  const save = (revision: number, size: number, enabled = true, namespace = 'blog', model = first) =>
    model.save(
      { namespace, key: 'reading', revision, definitionRevision: 1, values: { size, enabled, other: '' } },
      { caller },
    )
  assert.deepEqual(await save(0, 5), { revision: 0 })
  assert.deepEqual(await save(0, 10, true, 'user-center'), { revision: 1 })
  assert.deepEqual(await save(0, 5, false), { revision: 1 })
  assert.deepEqual(await save(0, 5), { error: 'conflict' })
  assert.deepEqual(await save(1, 7), { error: 'invalid' })
  const started = performance.now()
  const results = await Promise.all([save(1, 10), save(1, 10, true, 'blog', second)])
  assert.deepEqual(
    results.sort(x => ('error' in x ? 1 : -1)),
    [{ revision: 2 }, { error: 'conflict' }],
  )
  await until(() => values.every(v => v.at(-1) === 10))
  t.diagnostic(`save to both subscribers, including 25ms poll: ${Math.round(performance.now() - started)}ms`)
  assert.deepEqual(values, [
    [5, 10],
    [5, 10],
  ])
  // Fail at COMMIT, after the update, history insert and pg_notify have all run.
  await db.query(`CREATE FUNCTION ${schema}.reject_write() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'rollback fixture'; END; $$ LANGUAGE plpgsql`)
  await db.query(`CREATE CONSTRAINT TRIGGER fail_commit AFTER INSERT ON ${schema}.config_changes
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ${schema}.reject_write()`)
  await assert.rejects(save(2, 5), /rollback fixture/)
  await db.query(`DROP TRIGGER fail_commit ON ${schema}.config_changes`)
  assert.equal((await second.list(null, { caller }))[0].revision, 2)
  const listeners = await db.query(
    'SELECT pid FROM pg_stat_activity WHERE application_name=$1 AND datname=current_database()',
    [`9z-configs-${schema}`],
  )
  assert.equal(listeners.rowCount, 2)
  for (const { pid } of listeners.rows) await db.query('SELECT pg_terminate_backend($1)', [pid])
  await save(2, 20)
  await until(() => values.every(v => v.at(-1) === 20))
  assert.deepEqual(await second.register(reading, { caller: null }), true)
  assert.deepEqual(values, [
    [5, 10, 20],
    [5, 10, 20],
  ])
  assert.equal(
    (await db.query(`SELECT count(*) FROM ${schema}.config_changes WHERE namespace <> 'notes'`)).rows[0].count,
    '4',
  )
  lifetime.abort()
  await Promise.all(subscriptions)
  await save(3, 10)
  assert.deepEqual(values, [
    [5, 10, 20],
    [5, 10, 20],
  ])
  assert.equal((await second.list(null, { caller })).find(row => row.definition.namespace === 'blog')?.values.size, 10)
  let peer = primary
  const subscriber = createMicroClient({
    discovery: {
      async pick() {
        return peer
      },
    },
    routeTtlMs: 1,
    staleRouteMs: 0,
    circuitBreaker: false,
  })
  cleanup.defer(() => subscriber.close())
  const watch = new AbortController()
  const delivered: number[] = []
  const task = subscribeConfigs(subscriber, reading, {
    fields: ['size'],
    signal: watch.signal,
    onChange: next => {
      delivered.push(next.size)
    },
  })
  cleanup.defer(async () => {
    watch.abort()
    await task.catch(() => {})
  })
  await until(() => delivered[0] === 10)
  const standby = addresses.find(address => address.port !== primary.port)
  assert.ok(standby)
  peer = standby
  await a.stop()
  assert.deepEqual(await save(4, 5, true, 'blog', second), { revision: 5 })
  await until(() => delivered.at(-1) === 5)
  const renamed = { ...reading, title: '新的标题', definitionRevision: 2 }
  assert.equal(await second.register(renamed, { caller: null }), true)
  assert.equal(await second.register(reading, { caller: null }), false)
  assert.deepEqual(await save(5, 20, true, 'blog', second), { error: 'conflict' })
  const latest = (await second.list(null, { caller }))[0]
  assert.equal(latest.definition.title, renamed.title)
  assert.equal(latest.revision, 5)
  assert.equal(latest.values.size, 5)
  assert.deepEqual(delivered, [10, 5])
  const revoked = assert.rejects(task, { code: 'INVALID_ARGUMENT' })
  assert.equal(
    await second.register({ ...renamed, definitionRevision: 3, shared: ['enabled'] }, { caller: null }),
    true,
  )
  await revoked
  // Disconnect only the backend waiting on this test schema's first snapshot.
  const resume = new AbortController()
  const applied: boolean[] = []
  await db.query('BEGIN')
  await db.query(`LOCK TABLE ${schema}.business_configs IN ACCESS EXCLUSIVE MODE`)
  const recovery = subscribeConfigs(subscriber, reading, {
    signal: resume.signal,
    fields: ['enabled'],
    onChange(next) {
      applied.push(next.enabled)
      resume.abort()
    },
  }).catch((error: unknown) => error)
  cleanup.defer(async () => {
    resume.abort()
    await recovery
  })
  try {
    const lock = `SELECT pid FROM pg_locks WHERE relation = $1::regclass AND NOT granted AND mode='AccessShareLock'`
    let pid: number | undefined
    for (let i = 0; i < 100 && !pid; i++) {
      pid = (await db.query(lock, [`${schema}.business_configs`])).rows[0]?.pid
      if (!pid) await wait(20)
    }
    assert.ok(pid)
    await db.query('SELECT pg_terminate_backend($1)', [pid])
  } finally {
    await db.query('ROLLBACK')
  }
  assert.equal(await recovery, undefined)
  assert.deepEqual(applied, [true])

  // Launch without inheriting the test runner's react-server command line.
  const envFile = join(directory, 'settings.env')
  await writeFile(envFile, '')
  const child = spawn(
    process.execPath,
    ['--', fileURLToPath(new URL('../dist/cli.js', import.meta.url)), '--env-file', envFile],
    {
      env: {
        ...process.env,
        HOME: directory,
        REGISTRY_HOST: registry.address.host,
        REGISTRY_PORT: String(registry.address.port),
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  )
  let errors = ''
  child.stderr.on('data', chunk => {
    errors += chunk
  })
  const exited = once(child, 'exit')
  try {
    for (let i = 0; i < 200 && child.exitCode === null; i++) {
      if ((await b.ctx.registryClient.discovery.list({ service: 'configs' })).length === 2) break
      await wait(50)
    }
    assert.equal((await b.ctx.registryClient.discovery.list({ service: 'configs' })).length, 2, errors)
  } finally {
    child.kill('SIGTERM')
    await exited
  }
})
