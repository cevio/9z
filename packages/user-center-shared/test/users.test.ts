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
  is_admin: false,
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
  const missingAdmin = {
    async request() {
      const { is_admin: _isAdmin, ...incomplete } = profile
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
  await assert.rejects(getUserProfile(missingAdmin, { userId }), { code: 'INTERNAL' })
  await assert.rejects(getUserProfile(failed, { userId }), error => error === unavailable)
})

test('administrator status uses an independent RPC and rejects malformed replies', async () => {
  const { getUserAdminStatus } = await import('@9z/user-center-shared/users')
  const signal = new AbortController().signal
  const client: Parameters<typeof getUserAdminStatus>[0] = {
    async request(service, method, bytes, options) {
      assert.equal(service, 'user-center')
      assert.equal(method, 'users.admin-status')
      assert.deepEqual(bytes && decodeJson(bytes), { userId })
      assert.deepEqual(options, { signal })
      return encodeJson(true)
    },
  }
  assert.equal(await getUserAdminStatus(client, userId.toUpperCase(), { signal }), true)
  await assert.rejects(getUserAdminStatus({ request: async () => encodeJson({ is_admin: true }) }, userId), {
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
  await assert.rejects(getUserAccount({ request: async () => encodeJson({ ...account, is_admin: true }) }, cookie), {
    code: 'INTERNAL',
  })
})

test('passkey APIs share the account flow cookie path', () => {
  for (const action of ['register', 'rename', 'remove', 'login', 'verify'] as const) {
    assert.equal(passkeyApiPath(action), `${userCenterLoginEntry.submitPath}/passkeys/${action}`)
  }
})

test('administrative account lookup only sends a session and a bounded lookup', async () => {
  const { adminAccounts } = await import('@9z/user-center-shared/users')
  const client: Parameters<typeof adminAccounts>[0] = {
    async request(service, method, data) {
      assert.equal(service, 'user-center')
      assert.equal(method, 'users.accounts')
      assert.ok(data)
      assert.deepEqual(decodeJson(data), { cookie: 'session', ids: [userId] })
      return encodeJson([{ id: userId, email: 'a@example.org' }])
    },
  }
  assert.deepEqual(await adminAccounts(client, { cookie: 'session', ids: [userId] }), [
    { id: userId, email: 'a@example.org' },
  ])
  await assert.rejects(adminAccounts(client, { cookie: 'session', ids: [] }))
})
