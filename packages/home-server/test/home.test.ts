import { siteDefaults } from '@9z/home-shared/site'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { encodeJson } from '@9z/gateway-shared'
import {
  homeService,
  homeLayoutSaveMethod,
  homeResolveMethod,
  frontNavigationListMethod,
  getHomeLayout,
  listFrontNavigation,
  registerFrontNavigation,
  resolveHome,
  saveHomeLayout,
} from '@9z/home-shared'
import { ConfigCenterServer } from '@ainess/config-center-server'
import { RegistryServer } from '@ainess/registry-server'
import { rpcPayloadLimit } from '@ainess/rpc'
import pg from 'pg'
import { createHomeApp } from '../dist/app.js'

const databaseUrl = process.env.HOME_PG_TEST_URL
const host = '127.0.0.1'

test('Home persists publications and layouts independently of the Redis page cache', {
  skip: !databaseUrl,
}, async t => {
  const cleanup = new AsyncDisposableStack()
  t.after(() => cleanup.disposeAsync())
  const schema = `home_${randomUUID().replaceAll('-', '')}`
  const db = new pg.Client({ connectionString: databaseUrl })
  await db.connect()
  cleanup.defer(() => db.end())
  await db.query(`CREATE SCHEMA "${schema}"`)
  cleanup.defer(async () => {
    await db.query(`DROP SCHEMA "${schema}" CASCADE`)
  })
  const directory = await mkdtemp(join(tmpdir(), '9z-home-'))
  cleanup.defer(() => rm(directory, { recursive: true, force: true }))
  const socket = join(directory, 'redis.sock')
  const clusterNodes = process.env.HOME_TEST_REDIS_NODES
  if (!clusterNodes) {
    const redis = spawn('redis-server', [
      '--port',
      '0',
      '--unixsocket',
      socket,
      '--save',
      '',
      '--appendonly',
      'no',
      '--dir',
      directory,
    ])
    cleanup.defer(async () => {
      if (redis.exitCode !== null || redis.signalCode !== null) return
      const exited = once(redis, 'exit')
      redis.kill()
      await exited
    })
    await new Promise<void>((resolve, reject) => {
      redis.once('error', reject)
      redis.once('exit', code => reject(new Error(`Redis exited before listening: ${code}`)))
      redis.stdout.setEncoding('utf8').on('data', (line: string) => {
        if (line.includes('ready to accept connections')) resolve()
      })
    })
  }
  const config = clusterNodes ? { startupNodes: JSON.parse(clusterNodes) } : { path: socket }
  await writeFile(join(directory, 'redis.config.yaml'), JSON.stringify(config))
  await writeFile(
    join(directory, 'typeorm.config.yaml'),
    JSON.stringify({ url: databaseUrl, schema, synchronize: true }),
  )
  const registry = await RegistryServer.listen({ host, port: 0 })
  cleanup.defer(() => registry.close())
  const center = await ConfigCenterServer.listen({ directory, registry: registry.address, host, port: 0 })
  cleanup.defer(() => center.close())
  async function start() {
    const app = await createHomeApp(registry.address).start()
    cleanup.defer(() => app.stop())
    return app
  }
  const first = await start()
  const second = await start()
  const a = first.ctx.micro,
    b = second.ctx.micro
  const blank = { blocks: [], revision: 0 }
  assert.deepEqual(await getHomeLayout(a), { ...blank, site: siteDefaults })
  assert.deepEqual(await resolveHome(b), { site: siteDefaults, links: [], blocks: [] })
  const rsc = { moduleId: 'example', buildId: 'v1', entryId: 'featured' }
  const item = { id: 'one', title: '发布的区块', path: 'page', rsc }
  const source = { namespace: 'example', revision: 7, entries: [item] }
  await Promise.all([registerFrontNavigation(a, source), registerFrontNavigation(b, source)])
  await assert.rejects(registerFrontNavigation(b, { ...source, entries: [] }), { code: 'INVALID_ARGUMENT' })
  assert.deepEqual(await listFrontNavigation(a), [source])
  const ref = { kind: 'rsc', namespace: 'example', id: item.id } as const
  const row = {
    kind: 'columns' as const,
    columns: [
      { width: 63.5, blocks: [{ kind: 'paragraph' as const, text: '第一栏' }] },
      { width: 36.5, blocks: [{ kind: 'heading' as const, text: '第二栏' }] },
    ],
  }
  const draft = { ...blank, blocks: [ref, row] }
  await assert.rejects(
    a.request(homeService, homeLayoutSaveMethod, encodeJson({ ...draft, blocks: [{ ...ref, input: {} }] })),
    { code: 'INVALID_ARGUMENT' },
  )
  await assert.rejects(a.request(homeService, homeResolveMethod, encodeJson({})), { code: 'INVALID_ARGUMENT' })
  await t.test('a withdrawal committed while a new placement waits cannot be overwritten', async () => {
    const namespace = 'pending'
    await registerFrontNavigation(b, {
      namespace,
      revision: 1,
      entries: [{ ...item, rsc: { ...rsc, moduleId: namespace } }],
    })
    await db.query('BEGIN')
    let saving: ReturnType<typeof saveHomeLayout> | undefined
    try {
      await db.query(`LOCK TABLE "${schema}".home_layouts IN ACCESS EXCLUSIVE MODE`)
      saving = saveHomeLayout(a, { ...draft, blocks: [{ ...ref, namespace }] })
      const signal = AbortSignal.timeout(3000)
      while (
        !(
          await db.query('SELECT 1 FROM pg_locks WHERE relation = $1::regclass AND NOT granted', [
            `${schema}.home_layouts`,
          ])
        ).rowCount
      ) {
        await delay(10, undefined, { signal })
      }
      await db.query(`UPDATE "${schema}".home_publications SET entries='[]',revision=2 WHERE namespace=$1`, [namespace])
      await db.query('COMMIT')
    } catch (error) {
      await db.query('ROLLBACK')
      await saving
      throw error
    }
    assert.deepEqual(await saving, { error: 'unavailable' })
    assert.deepEqual(await getHomeLayout(b), { ...blank, site: siteDefaults })
  })
  const writes = await Promise.all([saveHomeLayout(a, draft), saveHomeLayout(b, draft)])
  assert.deepEqual(
    writes.filter(value => 'revision' in value),
    [{ revision: 1 }],
  )
  assert.deepEqual(
    writes.filter(value => 'error' in value),
    [{ error: 'conflict' }],
  )
  const expected = await resolveHome(a)
  assert.equal(expected.site.name, siteDefaults.name)
  assert.equal(expected.links[0].href, '/example/page')
  assert.deepEqual(expected.blocks, [{ kind: 'rsc', namespace: source.namespace, target: rsc }, row])
  await db.query('BEGIN')
  try {
    await db.query(`LOCK TABLE "${schema}".home_layouts, "${schema}".home_publications IN ACCESS EXCLUSIVE MODE`)
    assert.deepEqual(await resolveHome(b, { timeoutMs: 1500 }), expected, 'a warm page needs no database read')
  } finally {
    await db.query('ROLLBACK')
  }
  if (!clusterNodes) await first.ctx.ioredis.flushdb()
  await first.stop()
  await second.stop()
  const restarted = await start()
  const { micro } = restarted.ctx
  assert.deepEqual(await resolveHome(micro), expected)
  assert.deepEqual(await getHomeLayout(micro), { ...draft, revision: 1, site: siteDefaults })
  assert.deepEqual(await listFrontNavigation(micro), [source, { namespace: 'pending', revision: 2, entries: [] }])
  const next = { ...rsc, buildId: 'v2' }
  await registerFrontNavigation(micro, { ...source, revision: 8, entries: [{ ...item, rsc: next }] })
  assert.deepEqual((await resolveHome(micro)).blocks, [{ kind: 'rsc', namespace: source.namespace, target: next }, row])
  await registerFrontNavigation(micro, { ...source, revision: 9, entries: [] })
  await assert.rejects(registerFrontNavigation(micro, source), { code: 'INVALID_ARGUMENT' })
  assert.deepEqual((await resolveHome(micro)).blocks, [row])
  assert.deepEqual((await resolveHome(micro)).links, [])
  assert.deepEqual(await saveHomeLayout(micro, { ...draft, revision: 1, blocks: [row] }), { revision: 2 })

  await t.test('a JSON-valid title can be followed by a navigation withdrawal', async () => {
    const snapshot = {
      namespace: 'lone-surrogate',
      revision: 1,
      entries: [{ id: 'entry', title: '\ud800', path: 'posts' }],
    }
    await registerFrontNavigation(micro, snapshot)
    const withdrawal = { ...snapshot, revision: 2, entries: [] }
    await registerFrontNavigation(micro, withdrawal)
    assert.deepEqual(
      (await listFrontNavigation(micro)).find(entry => entry.namespace === snapshot.namespace),
      withdrawal,
    )
  })

  await t.test('publication list respects the RPC frame boundary', async () => {
    const snapshots = await listFrontNavigation(micro)
    const limit = rpcPayloadLimit()
    const large = {
      namespace: 'capacity-a',
      revision: 1,
      entries: [{ id: 'entry', title: 'a'.repeat(Math.floor(limit / 2)), path: 'posts' }],
    }
    const boundary = { namespace: 'capacity-b', revision: 1, entries: [{ id: 'entry', title: 'b', path: 'posts' }] }
    boundary.entries[0].title += 'b'.repeat(limit - encodeJson([...snapshots, large, boundary]).byteLength)
    await registerFrontNavigation(micro, large)
    await registerFrontNavigation(micro, boundary)
    assert.equal((await micro.request(homeService, frontNavigationListMethod)).byteLength, limit)
    const entry = boundary.entries[0]
    await registerFrontNavigation(micro, {
      ...boundary,
      revision: 2,
      entries: [{ ...entry, title: `${entry.title}b` }],
    })
    await assert.rejects(listFrontNavigation(micro), { code: 'RESOURCE_EXHAUSTED' })
  })
})
