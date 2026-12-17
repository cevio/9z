import { configProvider } from '@9z/configs-shared'
import { users } from '../dist/protocol/configs.js'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { decodeAuthorizationCommand, encodeAuthorizationResult } from '@9z/auth-center-shared'
import { defineService } from '@ainess/framework'
import type { MicroClient } from '@ainess/micro'
import { models } from '@ainess/model'
import { RpcError } from '@ainess/rpc'
import { Context } from '@deepseek-ai/cordis'
import { Redis } from 'ioredis'
import { type FindManyOptions, type FindOneOptions, type FindOptionsWhere, In } from 'typeorm'
import type { User } from '../dist/entities/user.js'
import { initialPasskeyName } from '../dist/models/passkey.model.js'
import accountModel, { AccountError, accountSchemas } from '../dist/models/account.model.js'
import userProfileModel from '../dist/models/user-profile.model.js'
import { passkeySettings } from '../dist/services/account-settings.service.js'

test('passkeys require explicit secure origins within the configured RP ID', () => {
  const site = { rpId: 'example.test', origins: ['https://example.test', 'https://www.example.test:8443'] }
  assert.deepEqual(passkeySettings.parse(site), site)
  assert.equal(passkeySettings.parse(undefined), undefined)
  assert.ok(passkeySettings.safeParse({ rpId: 'localhost', origins: ['http://localhost:3000'] }).success)
  for (const invalid of [
    { origin: site.origins[0] },
    { ...site, origins: [] },
    { ...site, rpId: 'www.example.test' },
    { ...site, rpId: 'https://example.test' },
    { ...site, origins: ['https://otherexample.test'] },
    { ...site, origins: ['https://*.example.test'] },
    { ...site, origins: ['https://example.test/'] },
    { ...site, origins: ['http://example.test'] },
    { rpId: '127.0.0.1', origins: ['https://127.0.0.1'] },
  ]) {
    assert.equal(passkeySettings.safeParse(invalid).success, false, JSON.stringify(invalid))
  }
})

test('passkey labels use the local provider name or a unique editable fallback', () => {
  const id = '1122af7c-a5a8-4a66-8335-ffd193846d97'
  assert.equal(initialPasskeyName(id, 'fbfc3007-154e-4ecc-8c0b-6e020557d7bd'), 'iCloud Keychain')
  assert.equal(initialPasskeyName(id, null), '通行密钥 · 1122AF')
  assert.equal(initialPasskeyName(id, '01234567-1234-1234-1234-0123456789ab'), '通行密钥 · 1122AF')
})

test('email credentials normalize only the email and reject extra input', () => {
  assert.deepEqual(accountSchemas.login.parse({ email: ' A@Example.COM ', password: ' secret ' }), {
    email: 'a@example.com',
    password: ' secret ',
  })
  assert.equal(accountSchemas.login.safeParse({ email: 'a@example.com', password: '' }).success, false)
  assert.equal(
    accountSchemas.login.safeParse({ email: 'a@example.com', password: 'secret', code: '012345' }).success,
    false,
  )
  assert.equal(
    accountSchemas.register.parse({ nick_name: '新用户', email: 'A@example.com', password: 'secret', code: '012345' })
      .code,
    '012345',
  )
  assert.equal(
    accountSchemas.register.safeParse({
      nick_name: '新用户',
      email: 'a@example.com',
      password: 'secret',
      code: '12345',
    }).success,
    false,
  )
})

test('registration requires the same trimmed nickname as editing a profile', () => {
  const input = { email: 'a@example.com', password: 'secret', code: '012345' }
  assert.equal(accountSchemas.register.safeParse(input).success, false)
  for (const nick_name of ['', '   ', 'a'.repeat(81), 'a\0b', String.fromCharCode(0xd800)]) {
    const result = accountSchemas.register.safeParse({ ...input, nick_name })
    assert.equal(result.success, false)
    if (!result.success) assert.deepEqual(result.error.issues[0]?.path, ['nick_name'])
  }
  assert.equal(accountSchemas.register.parse({ ...input, nick_name: ' 用户🪴 ' }).nick_name, '用户🪴')
  assert.equal(accountSchemas.register.safeParse({ ...input, nick_name: '用户', bio: '额外内容' }).success, false)
  assert.equal(
    accountSchemas.updateProfile.safeParse({
      userId: 'f9b14725-e533-411f-996a-202dd88c24d2',
      nick_name: '用户',
      website_url: 'javascript:alert(1)',
    }).success,
    false,
  )
})

test('password reset points a mismatch to the confirmation field', () => {
  const result = accountSchemas.resetPassword.safeParse({
    email: 'a@example.com',
    code: '123456',
    password: 'new password',
    confirmation: 'other password',
  })
  assert.equal(result.success, false)
  if (!result.success) assert.deepEqual(result.error.issues[0]?.path, ['confirmation'])
})

test('profile rejects characters that PostgreSQL cannot store in each text field', () => {
  const invalidValues = {
    nick_name: 'name\0tail',
    bio: 'text\0tail',
    avatar_url: 'https://example.test/\0image',
    website_url: 'https://example.test/\0page',
  }
  for (const [field, value] of Object.entries(invalidValues)) {
    const result = accountSchemas.updateProfile.safeParse({
      userId: 'f9b14725-e533-411f-996a-202dd88c24d2',
      nick_name: '用户',
      [field]: value,
    })
    assert.equal(result.success, false, field)
    if (!result.success) assert.deepEqual(result.error.issues[0]?.path, [field])
  }
})

test('password and profile schemas reject malformed Unicode while preserving emoji', () => {
  const invalid = String.fromCharCode(0xd800)
  const credentials = { email: 'unicode@example.test', password: invalid }
  const register = { ...credentials, code: '123456' }
  assert.equal(accountSchemas.login.safeParse(credentials).success, false)
  assert.equal(accountSchemas.register.safeParse({ ...register, nick_name: '用户' }).success, false)
  assert.equal(accountSchemas.resetPassword.safeParse({ ...register, confirmation: invalid }).success, false)
  const unicodePassword = '密碼🔑\ufffd'
  assert.equal(accountSchemas.login.parse({ ...credentials, password: unicodePassword }).password, unicodePassword)

  const edit = { userId: 'f9b14725-e533-411f-996a-202dd88c24d2', nick_name: '新用户🪴' }
  assert.deepEqual(accountSchemas.updateProfile.parse(edit), edit)
  assert.equal(accountSchemas.updateProfile.safeParse({ ...edit, nick_name: invalid }).success, false)
  assert.equal(accountSchemas.updateProfile.safeParse({ ...edit, bio: invalid }).success, false)
  const url = `https://example.test/${invalid}`
  assert.equal(accountSchemas.updateProfile.safeParse({ ...edit, avatar_url: url }).success, false)
  assert.equal(accountSchemas.updateProfile.safeParse({ ...edit, website_url: url }).success, false)
})

test('only a current administrator can read their account summary with a page of users', async t => {
  const userId = 'f9b14725-e533-411f-996a-202dd88c24d2'
  const createdAt = '2025-02-02T10:00:00.000Z'
  const account = { email: 'administrator@example.test', nick_name: '管理员', avatar_url: null }
  const expectedUser = {
    id: '08454e4b-6542-42a7-a41f-016d18d245bd',
    email: 'member@example.test',
    nick_name: null,
    avatar_url: 'https://example.test/member.png',
    level: 0,
    forbidden: true,
    created_at: createdAt,
  }
  let isAdmin = true
  let reads = 0
  const repository = {
    async findOne(options: FindOneOptions<User>) {
      assert.deepEqual(options, {
        where: { id: userId, level: 2, forbidden: false },
        select: { email: true, nick_name: true, avatar_url: true },
      })
      return isAdmin ? { ...account, password_hash: 'fixture-private-field' } : null
    },
    async findAndCount(options: FindManyOptions<User>) {
      assert.deepEqual(options, {
        select: {
          id: true,
          email: true,
          nick_name: true,
          avatar_url: true,
          level: true,
          forbidden: true,
          created_at: true,
        },
        order: { created_at: 'DESC', id: 'ASC' },
        skip: 20,
        take: 20,
      })
      reads += 1
      return [[{ ...expectedUser, created_at: new Date(createdAt), password_hash: 'fixture-private-field' }], 21]
    },
  }
  const manager = { getRepository: () => repository }
  const context = new Context()
  t.after(() => context.fiber.dispose())
  await defineService('typeorm', {
    setup: () => ({
      transaction<T>(isolation: string, execute: (transaction: typeof manager) => Promise<T>) {
        assert.equal(isolation, 'REPEATABLE READ')
        return execute(manager)
      },
    }),
  })
    .mount(context)
    .await()
  await defineService('userProfileCache', { setup: () => ({}) })
    .mount(context)
    .await()
  await context.plugin(models).await()
  await context.plugin(configProvider([users])).await()
  await context.models.register(userProfileModel).fiber.await()

  const list = context.models.userProfile.listForAdmin
  assert.equal(list.inputSchema.safeParse({ userId, page: 0 }).success, false)
  assert.equal(list.inputSchema.safeParse({ userId, page: Number.MAX_SAFE_INTEGER }).success, false)
  assert.deepEqual(await list({ userId, page: 2 }, { caller: null }), {
    account,
    users: [expectedUser],
    page: 2,
    pageSize: 20,
    total: 21,
  })
  isAdmin = false
  assert.equal(await list({ userId, page: 2 }, { caller: null }), null)
  assert.equal(reads, 1)
})

test('only an enabled administrator can change another account and disabling revokes before commit', async t => {
  const actorId = 'f9b14725-e533-411f-996a-202dd88c24d2'
  const userId = '08454e4b-6542-42a7-a41f-016d18d245bd'
  const target: Pick<User, 'id' | 'level' | 'forbidden'> = { id: userId, level: 0, forbidden: false }
  const actor = { id: actorId, level: 2 as const, forbidden: false }
  const state = new Map([
    [actorId, actor],
    [userId, target],
  ])
  let pending = new Map(state)
  const call = { caller: null }
  let revokeFailure = false
  let revocations = 0
  let updateAttempts = 0
  const repository = {
    async find(options: FindManyOptions<User>) {
      assert.deepEqual(options.where, { id: In([actorId, userId]) })
      assert.deepEqual(options.order, { id: 'ASC' })
      assert.deepEqual(options.lock, { mode: 'pessimistic_write' })
      return [...pending.values()]
    },
    async update(where: { id: string }, { forbidden }: { forbidden: boolean }) {
      assert.equal(where.id, userId)
      pending.set(where.id, { ...target, forbidden })
      updateAttempts++
      return { affected: 1 }
    },
  }
  const context = new Context()
  t.after(() => context.fiber.dispose())
  await defineService('typeorm', {
    setup: () => ({
      async transaction<T>(apply: (transaction: { getRepository: () => typeof repository }) => Promise<T>) {
        pending = new Map(state)
        const result = await apply({ getRepository: () => repository })
        for (const [id, account] of pending) state.set(id, account)
        return result
      },
    }),
  })
    .mount(context)
    .await()
  const request: MicroClient['request'] = async (_service, _method, bytes) => {
    assert.ok(bytes)
    assert.deepEqual(decodeAuthorizationCommand(bytes), { action: 'revoke', input: { userId } })
    assert.equal(state.get(userId)?.forbidden, false)
    revocations++
    if (revokeFailure) throw new RpcError('UNAVAILABLE', 'authorization fixture unavailable')
    return encodeAuthorizationResult('revoke', null)
  }
  await defineService('micro', { setup: () => ({ request }) })
    .mount(context)
    .await()
  await context.plugin(models).await()
  await context.models.register(accountModel).fiber.await()

  const setForbidden = context.models.userAccount.setForbidden
  const update = (forbidden: boolean, id = userId) =>
    setForbidden(
      setForbidden.inputSchema.parse({ actorId: actorId.toUpperCase(), userId: id.toUpperCase(), forbidden }),
      call,
    )
  await update(true)
  assert.equal(state.get(userId)?.forbidden, true)
  await update(true)
  assert.equal(updateAttempts, 1)
  assert.equal(revocations, 1)
  await update(false)
  assert.equal(state.get(userId)?.forbidden, false)
  assert.equal(revocations, 1)

  revokeFailure = true
  await assert.rejects(update(true), /授权服务暂不可用/u)
  assert.equal(state.get(userId)?.forbidden, false)
  assert.equal(updateAttempts, 3)
  assert.equal(revocations, 2)

  await assert.rejects(update(true, actorId), { status: 403 })
  state.set(actorId, { ...actor, forbidden: true })
  await assert.rejects(update(true), { status: 403 })
  state.set(actorId, { ...actor, level: 0 })
  await assert.rejects(update(true), { status: 403 })
  state.set(actorId, actor)
  state.delete(userId)
  await assert.rejects(update(true), { status: 404 })
  assert.equal(updateAttempts, 3)
  assert.equal(revocations, 2)
})

const redisTestOptions = {
  skip: spawnSync('redis-server', ['--version']).error ? 'Redis server executable is required' : false,
  timeout: 10_000,
}

async function startAccountModel(
  t: TestContext,
  repository: object,
  send?: (signal?: AbortSignal) => Promise<void>,
  request: MicroClient['request'] = async () => Buffer.from('{"ok":true,"value":null}'),
) {
  const cleanup = new AsyncDisposableStack()
  t.after(() => cleanup.disposeAsync())
  const directory = await mkdtemp(join(tmpdir(), '9z-account-model-'))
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
  const context = new Context()
  cleanup.defer(() => context.fiber.dispose())
  let deliveredCode: string | undefined
  const manager = { getRepository: () => repository }
  const deps = [
    defineService('ioredis', { setup: () => redis }),
    defineService('typeorm', {
      setup: () => ({
        ...manager,
        transaction: <R>(fn: (transaction: typeof manager) => Promise<R>) => fn(manager),
      }),
    }),
    defineService('micro', { setup: () => ({ request }) }),
    defineService('userProfileCache', { setup: () => ({ refresh: async () => undefined }) }),
    defineService('userCenterSettings', {
      setup: () => ({ verificationSecret: 'test-verification-secret-0123456789' }),
    }),
    defineService('userCenterMail', {
      setup: () => ({
        async sendCode(_email: string, code: string, _purpose: string, signal?: AbortSignal) {
          await send?.(signal)
          deliveredCode = code
        },
      }),
    }),
  ]
  for (const service of deps) await service.mount(context).await()
  await context.plugin(models).await()
  await context.models.register(accountModel).fiber.await()
  return {
    account: context.models.userAccount,
    redis,
    lastCode() {
      assert.ok(deliveredCode)
      return deliveredCode
    },
  }
}

test('cancelling verification delivery releases its reservation for retry', redisTestOptions, async t => {
  const email = 'cancelled-delivery@example.test'
  const request = new AbortController()
  const delivery = new EventEmitter()
  const entered = once(delivery, 'started')
  let attempts = 0
  const { account, redis } = await startAccountModel(t, { existsBy: async () => false }, signal => {
    if (++attempts > 1) return Promise.resolve()
    delivery.emit('started', signal)
    if (!signal) return Promise.reject(new Error('The delivery did not receive the caller signal'))
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
  })
  const result = account.sendRegistrationCode({ email }, { caller: null, signal: request.signal })
  const rejected = assert.rejects(result, { name: 'AbortError' })
  const [signal] = await entered
  request.abort()
  await rejected
  assert.equal(signal, request.signal)
  const key = `9z:user-center:code:register:${createHash('sha256').update(email).digest('hex')}`
  assert.equal(await redis.exists(key), 0)
  await account.sendRegistrationCode({ email }, { caller: null })
  assert.match((await redis.hget(key, 'digest')) ?? '', /^[a-f0-9]{64}$/u)
})

test('verification already delivered stays active when its caller cancels', redisTestOptions, async t => {
  const email = 'delivered-before-cancellation@example.test'
  const request = new AbortController()
  const { account, redis } = await startAccountModel(t, { existsBy: async () => false }, async () => request.abort())
  await account.sendRegistrationCode({ email }, { caller: null, signal: request.signal })
  const key = `9z:user-center:code:register:${createHash('sha256').update(email).digest('hex')}`
  assert.match((await redis.hget(key, 'digest')) ?? '', /^[a-f0-9]{64}$/u)
})

test('verification delivery and throttling report the Redis retry window', redisTestOptions, async t => {
  const email = 'retry-window@example.test'
  const { account, redis } = await startAccountModel(t, { existsBy: async () => false })
  const send = () => account.sendRegistrationCode({ email }, { caller: null })
  assert.equal(await send(), 60)
  const key = `9z:user-center:code:register:${createHash('sha256').update(email).digest('hex')}`
  const [seconds, micros] = await redis.time()
  await redis.hset(key, 'nextSend', Number(seconds) * 1000 + Math.floor(Number(micros) / 1000) + 3500)
  await assert.rejects(send(), error => {
    assert.ok(error instanceof AccountError)
    assert.equal(error.status, 429)
    assert.ok(error.retryAfter !== undefined && error.retryAfter > 0 && error.retryAfter <= 4)
    return true
  })
})

test('verification delivery reports the remaining window after the mail is sent', redisTestOptions, async t => {
  const email = 'delayed-delivery@example.test'
  const key = `9z:user-center:code:register:${createHash('sha256').update(email).digest('hex')}`
  const { account, redis } = await startAccountModel(t, { existsBy: async () => false }, async () => {
    const [seconds, micros] = await redis.time()
    await redis.hset(key, 'nextSend', Number(seconds) * 1000 + Math.floor(Number(micros) / 1000) + 3500)
  })
  const retryAfter = await account.sendRegistrationCode({ email }, { caller: null })
  assert.ok(retryAfter > 0 && retryAfter <= 4, `The remaining wait was ${retryAfter} seconds`)
})

test(
  'the password reset acknowledgement uses the same wait for known and unknown emails',
  redisTestOptions,
  async t => {
    const email = 'known-reset@example.test'
    const key = `9z:user-center:code:reset:${createHash('sha256').update(email).digest('hex')}`
    const repository = { existsBy: async (input: { email: string }) => input.email === email }
    const { account, redis } = await startAccountModel(t, repository, async () => {
      const [seconds, micros] = await redis.time()
      await redis.hset(key, 'nextSend', Number(seconds) * 1000 + Math.floor(Number(micros) / 1000) + 3500)
    })
    const unknownWait = await account.sendResetCode({ email: 'unknown-reset@example.test' }, { caller: null })
    assert.equal(await account.sendResetCode({ email }, { caller: null }), unknownWait)
    await assert.rejects(account.sendResetCode({ email }, { caller: null }), error => {
      assert.ok(error instanceof AccountError)
      assert.equal(error.status, 429)
      assert.ok(error.retryAfter !== undefined && error.retryAfter > 0 && error.retryAfter <= 4)
      return true
    })
  },
)

test(
  'an older password reset cannot overwrite a newer reset after its Redis claim expires',
  redisTestOptions,
  async t => {
    const resetBarrier = new EventEmitter()
    const paused = once(resetBarrier, 'paused')
    const resume = once(resetBarrier, 'resume')
    let passwordHash = 'original-password-hash'
    let blockFirstWrite = true
    const repository = {
      async existsBy() {
        return true
      },
      async findOne() {
        return { id: 'db1dad91-c82f-47ad-bb5e-4de6cd916818', password_hash: passwordHash }
      },
      async update(where: { password_hash?: string }, values: { password_hash: string }) {
        if (blockFirstWrite) {
          blockFirstWrite = false
          resetBarrier.emit('paused')
          await resume
        }
        if (where.password_hash !== undefined && where.password_hash !== passwordHash) return { affected: 0 }
        passwordHash = values.password_hash
        return { affected: 1 }
      },
    }
    const { account, redis, lastCode } = await startAccountModel(t, repository)
    const call = { caller: null }
    const email = 'reset@example.test'
    const key = `9z:user-center:code:reset:${createHash('sha256').update(email).digest('hex')}`
    async function requestCode() {
      await account.sendResetCode({ email }, call)
      return lastCode()
    }
    function reset(code: string, password: string) {
      return account.resetPassword({ email, code, password, confirmation: password }, call)
    }
    const older = reset(await requestCode(), 'older-reset-password').then(
      () => undefined,
      (error: unknown) => error,
    )
    let newerPasswordHash: string
    try {
      await Promise.race([
        paused,
        older.then(() => {
          throw new Error('The older reset completed before reaching the controlled write')
        }),
      ])
      assert.equal(await redis.pexpire(key, 0), 1)
      await reset(await requestCode(), 'newer-reset-password')
      newerPasswordHash = passwordHash
    } finally {
      resetBarrier.emit('resume')
      await older
    }
    const staleReset = await older
    assert.ok(staleReset instanceof AccountError)
    assert.equal(staleReset.status, 400)
    assert.equal(passwordHash, newerPasswordHash)
  },
)

test('registration clears prior login limits only after inserting the new account', redisTestOptions, async t => {
  type StoredAccount = Pick<User, 'id' | 'password_hash' | 'nick_name'>
  let stored: StoredAccount | undefined
  let failInsert = true
  const repository = {
    async existsBy() {
      return Boolean(stored)
    },
    async findOne() {
      return stored ?? null
    },
    async insert(record: StoredAccount) {
      if (failInsert) throw new Error('test insert failed')
      stored = record
    },
  }
  const { account, redis, lastCode } = await startAccountModel(t, repository)
  const email = 'new-account@example.test'
  const password = '密码🔑'
  const key = `9z:user-center:login:${createHash('sha256').update(email).digest('hex')}`
  const call = { caller: null }
  await redis.set(key, 10, 'PX', 900_000)
  await assert.rejects(
    account.login({ email, password }, call),
    (error: unknown) => error instanceof AccountError && error.status === 429,
  )
  await account.sendRegistrationCode({ email }, call)
  const input = accountSchemas.register.parse({ email, password, code: lastCode(), nick_name: ' 新用户 ' })
  await assert.rejects(account.register(input, call), /test insert failed/u)
  assert.equal(await redis.get(key), '11')

  failInsert = false
  await account.register(input, call)
  assert.equal(stored?.nick_name, '新用户')
  assert.equal(await redis.get(key), null)
  assert.ok(await account.login({ email, password }, call))
})

test('a disabled account cannot log in or edit its profile', redisTestOptions, async t => {
  type StoredAccount = Pick<User, 'id' | 'password_hash' | 'forbidden' | 'nick_name'>
  let user: StoredAccount | undefined
  let authReads = 0
  let profileWrites = 0
  const repository = {
    async existsBy() {
      return Boolean(user)
    },
    async findOne(options: FindOneOptions<User>) {
      if (options.lock) assert.deepEqual(options.lock, { mode: 'pessimistic_read' })
      return user
    },
    async insert(record: Omit<StoredAccount, 'forbidden'>) {
      user = { ...record, forbidden: false }
    },
    async update(where: FindOptionsWhere<User>) {
      if (user?.forbidden && where.forbidden === false) return { affected: 0 }
      profileWrites++
      return { affected: 1 }
    },
  }
  const { account, redis, lastCode } = await startAccountModel(t, repository, undefined, async () => {
    authReads++
    return encodeAuthorizationResult('readEpoch', null)
  })
  const email = 'disabled@example.test'
  const password = 'Passphrase for disabled account'
  const loginKey = `9z:user-center:login:${createHash('sha256').update(email).digest('hex')}`
  const call = { caller: null }
  await account.sendRegistrationCode({ email }, call)
  await account.register({ email, password, code: lastCode(), nick_name: '会员' }, call)
  assert.ok(user)
  user.forbidden = true

  await assert.rejects(account.login({ email, password: 'wrong password' }, call), { status: 401 })
  assert.equal(await redis.get(loginKey), '1')
  await assert.rejects(account.login({ email, password }, call), {
    status: 403,
    code: 'ACCOUNT_FORBIDDEN',
    message: '账号已禁用',
  })
  assert.equal(await redis.get(loginKey), null)
  assert.equal(authReads, 0)
  await assert.rejects(account.updateProfile({ userId: user.id, nick_name: 'Disabled' }, call), {
    status: 401,
  })
  assert.equal(profileWrites, 0)
})
