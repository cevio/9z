import assert from 'node:assert/strict'
import { test } from 'node:test'
import { passkeyApiPath, userCenterLoginEntry } from '@9z/user-center-shared'
import { decodeJson, encodeJson } from '@9z/gateway-shared/protocol'
import {
  decodeUserLookupRequest,
  encodeUserProfileResult,
  getUserProfile,
  type UserProfile,
} from '@9z/user-center-shared/users'

const userId = 'f1da2fde-3ebf-42da-97f7-127b15c8c103'
const profile: UserProfile = {
  userId,
  nick_name: '作者',
  avatar_url: null,
  bio: null,
  website_url: null,
  level: 0,
}

test('one internal RPC returns the complete user profile and passes caller options through', async () => {
  const signal = new AbortController().signal
  const calls: unknown[][] = []
  const client: Parameters<typeof getUserProfile>[0] = {
    async request(service, method, bytes, options) {
      calls.push([service, method, bytes && decodeJson(bytes), options])
      return encodeUserProfileResult(profile)
    },
  }

  assert.deepEqual(await getUserProfile(client, { userId: userId.toUpperCase() }, { signal }), profile)
  assert.deepEqual(calls, [['user-center', 'users.profile', { userId }, { signal }]])
})

test('user lookup normalizes UUIDs and rejects malformed requests', () => {
  assert.deepEqual(decodeUserLookupRequest(encodeJson({ userId: userId.toUpperCase() })), { userId })
  for (const input of [{ userId: 'invalid' }, { userId, includeAdmin: true }]) {
    assert.throws(() => decodeUserLookupRequest(encodeJson(input)), { code: 'INVALID_ARGUMENT' })
  }
  assert.throws(() => decodeUserLookupRequest(Uint8Array.of(0xff)), { code: 'INVALID_ARGUMENT' })
})

test('unknown users resolve to null and invalid profiles fail', async () => {
  const missing: Parameters<typeof getUserProfile>[0] = {
    async request() {
      return encodeUserProfileResult(null)
    },
  }
  const missingLevel = {
    async request() {
      const { level: _level, ...incomplete } = profile
      return encodeJson(incomplete)
    },
  }
  const invalid = {
    async request() {
      return encodeJson({ ...profile, email: 'private@example.com' })
    },
  }
  const unavailable = Object.assign(new Error('Unavailable'), { code: 'UNAVAILABLE' })
  const failed = {
    async request() {
      throw unavailable
    },
  }

  assert.equal(await getUserProfile(missing, { userId }), null)
  await assert.rejects(getUserProfile(invalid, { userId }), { code: 'INTERNAL' })
  await assert.rejects(getUserProfile(missingLevel, { userId }), { code: 'INTERNAL' })
  await assert.rejects(getUserProfile(failed, { userId }), error => error === unavailable)
})

test('access level uses an independent RPC and rejects malformed replies', async () => {
  const { getUserLevel, canAccessControl, isSuperAdmin } = await import('@9z/user-center-shared/users')
  const signal = new AbortController().signal
  const client: Parameters<typeof getUserLevel>[0] = {
    async request(service, method, bytes, options) {
      assert.equal(service, 'user-center')
      assert.equal(method, 'users.access-level')
      assert.deepEqual(bytes && decodeJson(bytes), { userId })
      assert.deepEqual(options, { signal })
      return encodeJson(1)
    },
  }
  assert.equal(await getUserLevel(client, userId.toUpperCase(), { signal }), 1)
  for (const level of [null, 0, 1, 2] as const) {
    assert.equal(await getUserLevel({ request: async () => encodeJson(level) }, userId), level)
    assert.equal(canAccessControl(level), level === 1 || level === 2)
    assert.equal(isSuperAdmin(level), level === 2)
  }
  for (const invalid of [true, false, -1, 3, '2', { level: 2 }])
    await assert.rejects(getUserLevel({ request: async () => encodeJson(invalid) }, userId), {
      code: 'INTERNAL',
    })
})

test('the current account lookup sends the session cookie and validates the private summary', async () => {
  const { getUserAccount, decodeUserAccountRequest, encodeUserAccountResult } = await import(
    '@9z/user-center-shared/users'
  )
  const signal = new AbortController().signal
  const cookie = 'session=verified'
  const account = { email: 'owner@example.test', nick_name: '作者', avatar_url: null }
  const client: Parameters<typeof getUserAccount>[0] = {
    async request(service, method, bytes, options) {
      assert.equal(service, 'user-center')
      assert.equal(method, 'users.account')
      assert.deepEqual(bytes && decodeUserAccountRequest(bytes), { cookie })
      assert.deepEqual(options, { signal })
      return encodeUserAccountResult(account)
    },
  }
  assert.deepEqual(await getUserAccount(client, cookie, { signal }), account)
  assert.equal(await getUserAccount({ request: async () => encodeUserAccountResult(null) }, cookie), null)
  assert.throws(() => decodeUserAccountRequest(encodeJson({ cookie, userId })), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(getUserAccount({ request: async () => encodeJson({ ...account, level: 2 }) }, cookie), {
    code: 'INTERNAL',
  })
})

test('passkey APIs share the account flow cookie path', () => {
  for (const action of ['register', 'rename', 'remove', 'login', 'verify'] as const) {
    assert.equal(passkeyApiPath(action), `${userCenterLoginEntry.submitPath}/passkeys/${action}`)
  }
})

test('administrative account lookup only sends a session and a bounded lookup', async () => {
  const { adminAccounts, decodeAdminAccounts, encodeAdminAccounts } = await import('@9z/user-center-shared/users')
  const account = { id: userId, email: 'a@example.org', nick_name: '作者' }
  const after = 'ccf71a53-0e55-47f6-8975-d19064ec75a3'
  const client: Parameters<typeof adminAccounts>[0] = {
    async request(service, method, data) {
      assert.equal(service, 'user-center')
      assert.equal(method, 'users.accounts')
      assert.ok(data)
      const query = decodeAdminAccounts(data)
      if ('level' in query) {
        assert.deepEqual(query, { cookie: 'session', level: 1, after })
        return encodeAdminAccounts([{ id: userId }])
      }
      assert.deepEqual(query, { cookie: 'session', ids: [userId] })
      return encodeAdminAccounts([account])
    },
  }
  assert.deepEqual(await adminAccounts(client, { cookie: 'session', ids: [userId] }), [account])
  assert.deepEqual(await adminAccounts(client, { cookie: 'session', level: 1, after }), [{ id: userId }])
  for (const query of [
    { level: 1, ids: [userId] },
    { keyword: '作者', level: 1, after: userId },
  ]) {
    const request = { cookie: 'session', ...query }
    assert.deepEqual(decodeAdminAccounts(encodeJson(request)), request)
  }
  for (const filter of [{ level: 3 }, { level: 1, ids: [userId], keyword: '作者' }, { keyword: '', level: 1 }]) {
    assert.throws(() => decodeAdminAccounts(encodeJson({ cookie: 'session', ...filter })), { code: 'INVALID_ARGUMENT' })
  }
  await assert.rejects(adminAccounts(client, { cookie: 'session', ids: [] }))
})

test('administrative account replies must match the lookup and advance the cursor', async () => {
  const { adminAccounts } = await import('@9z/user-center-shared/users')
  const lookup = { cookie: 'session', ids: [userId] }
  const search = { cookie: 'session', level: 1, after: userId } as const
  const account = { id: userId, email: 'a@example.org', nick_name: null }
  for (const [input, result] of [
    [lookup, [{ id: userId }]],
    [lookup, [{ ...account, id: 'ccf71a53-0e55-47f6-8975-d19064ec75a3' }]],
    [search, [account]],
    [search, [{ id: userId }]],
  ] as const) {
    await assert.rejects(adminAccounts({ request: async () => encodeJson([...result]) }, input), { code: 'INTERNAL' })
  }
})
