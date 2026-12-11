import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { userCenterLoginEntry } from '@9z/user-center-shared'
import { defineService } from '@ainess/framework'
import { Context } from '@deepseek-ai/cordis'
import { Cluster, Redis } from 'ioredis'
import { createWebAuthorizationAdapter } from '../dist/adapters/web-authorization-adapter.js'
import { AuthorizationScene, authContinuePath } from '@9z/auth-center-shared/scene'
import { createAuthCenterService } from '../dist/services/auth-center.service.js'
import { RedisWebAuthorizationStore, WEB_FLOW_AGE, WEB_SESSION_AGE } from '../dist/stores/web-store.js'

const clusterNodes = process.env.AUTH_CENTER_TEST_REDIS_NODES
const redisOptions = {
  skip: !clusterNodes && spawnSync('redis-server', ['--version']).error ? 'Redis server executable is required' : false,
  timeout: 10_000,
}

async function startStore(t: TestContext) {
  const cleanup = new AsyncDisposableStack()
  t.after(() => cleanup.disposeAsync())

  if (clusterNodes) {
    const nodes = clusterNodes.split(',').map(port => ({ host: '127.0.0.1', port: Number(port) }))
    const cluster = new Cluster(nodes, { scaleReads: 'slave' })
    cleanup.defer(() => cluster.disconnect())
    return { store: new RedisWebAuthorizationStore(cluster), redis: cluster }
  }

  const directory = await mkdtemp(join(tmpdir(), '9z-auth-store-'))
  cleanup.defer(() => rm(directory, { recursive: true, force: true }))
  const socket = join(directory, 'redis.sock')
  const child = spawn(
    'redis-server',
    ['--port', '0', '--unixsocket', socket, '--save', '', '--appendonly', 'no', '--dir', directory],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  cleanup.defer(async () => {
    if (child.exitCode !== null || child.signalCode !== null || !child.pid) return
    const exited = once(child, 'exit')
    child.kill()
    await exited
  })
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', code => reject(new Error(`Redis exited before listening: ${code}`)))
    child.stdout.setEncoding('utf8').on('data', (line: string) => {
      if (line.includes('ready to accept connections')) resolve()
    })
  })
  const redis = new Redis({ path: socket })
  cleanup.defer(() => redis.disconnect())
  return { store: new RedisWebAuthorizationStore(redis), redis }
}

test('authorization issues and clears a single flow cookie on the user-center ingress path', redisOptions, async t => {
  const { redis, store } = await startStore(t)
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  const connection = defineService('ioredis', { setup: () => redis })
  await connection.mount(ctx).await()
  await createAuthCenterService({
    createWebAdapter: store => createWebAuthorizationAdapter(store, userCenterLoginEntry.path),
    submitPath: userCenterLoginEntry.submitPath,
  })
    .mount(ctx)
    .await()

  const start = await ctx.authCenter.beginWeb({ scene: AuthorizationScene.Web, headers: new Headers() })
  assert.equal(start.kind, 'login_required')

  const { challenge, binding } = start.flow
  const path = '/-/user-center'
  const name = `__Secure-9z_flow-${challenge}`
  const attributes = 'HttpOnly; Secure; SameSite=Strict'
  assert.deepEqual(start.response.headers['set-cookie'], [
    `${name}=${binding}; Path=${path}; Max-Age=${WEB_FLOW_AGE}; ${attributes}`,
  ])

  const completed = await ctx.authCenter.completeWebLogin(start.flow, {
    userId: randomUUID(),
    authTime: Date.now(),
    credentialEpoch: null,
  })
  assert.deepEqual(
    completed.headers['set-cookie'].filter(cookie => cookie.startsWith(`${name}=`)),
    [`${name}=; Path=${path}; Max-Age=0; ${attributes}`],
  )

  const returnTo = '/~/old/path?tag=auth'
  const previousFlow = { ...(await store.begin({ returnTo })), returnTo, identity: null }
  const resumed = await ctx.authCenter.completeWebLogin(previousFlow, {
    userId: randomUUID(),
    authTime: Date.now(),
    credentialEpoch: null,
  })
  assert.equal(resumed.body.redirectTo, authContinuePath)
  assert.deepEqual(resumed.view, { href: '/' })
})

test('silent identity uses the Web adapter check without applying authorization', redisOptions, async t => {
  const { redis } = await startStore(t)
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  await defineService('ioredis', { setup: () => redis })
    .mount(ctx)
    .await()

  const signedIn = new Headers({ cookie: '__Host-9z_session=fixture' })
  const signedOut = new Headers()
  const interrupted = new Headers()
  const unavailable = new Error('session store unavailable')
  const identity = { userId: randomUUID(), authTime: Date.now(), sessionId: 'fixture-session' }
  const checked: Headers[] = []
  const unexpected = () => assert.fail('Silent lookup should only call check')
  await createAuthCenterService({
    createWebAdapter: () => ({
      async check({ scene, headers }) {
        assert.equal(scene, AuthorizationScene.Web)
        checked.push(headers)
        if (headers === interrupted) throw unavailable
        const params = { returnTo: '/' }
        if (headers === signedIn) return { kind: 'ready', params, identity }
        return { kind: 'login_required', params }
      },
      applyAuthorization: unexpected,
      buildResponse: unexpected,
      logout: unexpected,
    }),
    submitPath: userCenterLoginEntry.submitPath,
  })
    .mount(ctx)
    .await()

  assert.deepEqual(await ctx.authCenter.findWebIdentity(signedIn), identity)
  assert.equal(await ctx.authCenter.findWebIdentity(signedOut), null)
  await assert.rejects(ctx.authCenter.findWebIdentity(interrupted), unavailable)
  assert.deepEqual(checked, [signedIn, signedOut, interrupted])
})

test('login continuation is tied to its browser and only one request issues a session', redisOptions, async t => {
  const { store } = await startStore(t)
  const { challenge, binding } = await store.begin({ returnTo: '/test?from=login' })
  const other = await store.begin({ returnTo: '/other' })
  const identity = { userId: 'user-1', authTime: Date.now(), credentialEpoch: null }

  assert.equal(await store.read(challenge, other.binding), null)
  assert.equal(await store.finish(challenge, other.binding, identity), null)
  assert.deepEqual(await store.read(challenge, binding), { returnTo: '/test?from=login', identity: null })

  const attempts = await Promise.all(Array.from({ length: 6 }, () => store.finish(challenge, binding, identity)))
  const successful = attempts.filter(attempt => attempt !== null)
  assert.equal(successful.length, 1)
  const [result] = successful
  assert.ok(result.token)
  assert.equal(result.maxAge, WEB_SESSION_AGE)
  assert.equal(result.returnTo, '/test?from=login')
  assert.equal(await store.read(challenge, binding), null)
  assert.equal((await store.findSession(result.token))?.userId, identity.userId)
  assert.notEqual((await store.findSession(result.token))?.sessionId, result.token)

  await store.revokeSession(result.token)
  assert.equal(await store.findSession(result.token), null)
  assert.deepEqual(await store.read(other.challenge, other.binding), { returnTo: '/other', identity: null })
})

test('profile completion keeps the verified account and original authentication time', redisOptions, async t => {
  const { store } = await startStore(t)
  const { challenge, binding } = await store.begin({ returnTo: '/' })
  const identity = { userId: 'user-2', authTime: Date.now(), credentialEpoch: null }
  const other = { ...identity, userId: 'other-user' }
  const retry = { ...identity, authTime: identity.authTime + 1 }

  assert.equal(await store.hold(challenge, binding, identity), true)
  assert.equal(await store.hold(challenge, binding, retry), true)
  assert.equal(await store.hold(challenge, binding, other), false)
  assert.deepEqual(await store.read(challenge, binding), { returnTo: '/', identity })
  assert.equal(await store.finish(challenge, binding, other), null)
  const result = await store.finish(challenge, binding, retry)
  assert.ok(result?.token)
  assert.equal((await store.findSession(result.token))?.authTime, identity.authTime)
  assert.equal(await store.hold(challenge, binding, identity), false)
})

test('password reset invalidates existing sessions and held password proofs', redisOptions, async t => {
  const { store } = await startStore(t)
  const userId = randomUUID()
  const initialEpoch = await store.readEpoch(userId)
  assert.equal(initialEpoch, null)
  const identity = { userId, authTime: Date.now() + 30_000, credentialEpoch: initialEpoch }
  const initial = await store.begin({ returnTo: '/' })
  const prior = await store.finish(initial.challenge, initial.binding, identity)
  assert.ok(prior?.token)
  const pending = await store.begin({ returnTo: '/' })
  assert.equal(await store.hold(pending.challenge, pending.binding, identity), true)

  await store.revokeUser(userId)
  assert.equal(await store.findSession(prior.token), null)
  const credentialEpoch = await store.readEpoch(userId)
  assert.ok(credentialEpoch)
  const freshIdentity = { userId, authTime: Date.now() - 30_000, credentialEpoch }
  assert.equal(await store.read(pending.challenge, pending.binding), null)
  assert.equal(await store.finish(pending.challenge, pending.binding, freshIdentity), null)
  const next = await store.begin({ returnTo: '/' })
  const fresh = await store.finish(next.challenge, next.binding, freshIdentity)
  assert.ok(fresh?.token)
  const session = await store.findSession(fresh.token)
  assert.ok(session?.sessionId)
  assert.deepEqual(session, { userId, authTime: freshIdentity.authTime, sessionId: session.sessionId })

  await store.revokeUser(userId)
  assert.notEqual(await store.readEpoch(userId), credentialEpoch)
  assert.equal(await store.findSession(fresh.token), null)
})

test('sessions without a verified credential epoch require a new login', redisOptions, async t => {
  const { store, redis } = await startStore(t)
  const userId = randomUUID()
  const authTime = Date.now()
  const { challenge, binding } = await store.begin({ returnTo: '/' })
  const session = await store.finish(challenge, binding, { userId, authTime, credentialEpoch: null })
  assert.ok(session)
  const [slot] = session.token.split('.')
  const sessionHash = createHash('sha256').update(session.token).digest('base64url')
  const key = `9z:auth-center:web:{${slot}}:session:${sessionHash}`
  await redis.set(key, JSON.stringify({ userId, authTime }), 'KEEPTTL')

  assert.equal(await store.findSession(session.token), null)
})

test('flow secrets are hashed and the Redis deadlines are absolute', redisOptions, async t => {
  const { store, redis } = await startStore(t)
  const { challenge, binding } = await store.begin({ returnTo: '/' })
  const identity = { userId: randomUUID(), authTime: Date.now(), credentialEpoch: null }
  const digest = (value: string) => createHash('sha256').update(value).digest('base64url')
  const slot = `9z:auth-center:web:{${digest(challenge)}}`
  const flowKey = `${slot}:flow`
  const flow = await redis.eval("return redis.call('GET', KEYS[1])", 1, flowKey)
  assert.deepEqual(JSON.parse(String(flow)), { bindingHash: digest(binding), returnTo: '/' })
  const flowTtl = await redis.ttl(flowKey)
  assert.ok(flowTtl > 0 && flowTtl <= WEB_FLOW_AGE)
  await redis.expire(flowKey, 60)
  assert.equal(await store.hold(challenge, binding, identity), true)
  const heldTtl = await redis.ttl(flowKey)
  assert.ok(heldTtl > 0 && heldTtl <= 60)

  const result = await store.finish(challenge, binding, identity)
  assert.ok(result?.token)
  const sessionKey = `${slot}:session:${digest(result.token)}`
  const session = await redis.eval("return redis.call('GET', KEYS[1])", 1, sessionKey)
  assert.deepEqual(JSON.parse(String(session)), identity)
  const ttl = await redis.ttl(sessionKey)
  assert.ok(ttl > 0 && ttl <= WEB_SESSION_AGE)
  await redis.pexpire(sessionKey, 0)
  assert.equal(await store.findSession(result.token), null)
})
