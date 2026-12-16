import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  authCenter,
  decodeAuthorizationCommand,
  encodeAuthorizationFailure,
  encodeAuthorizationResult,
  requestAuthorization,
  webAuthorizationMethod,
} from '@9z/auth-center-shared'
import { accessVerifier } from '@9z/auth-center-shared/access'

test('one Web client forwards the request and signal, distinguishing a signed-out session from a service failure', async () => {
  const input = { cookie: 'session=fixture' }
  const signal = AbortSignal.timeout(1000)
  const failure = { status: 503, message: 'unavailable' }
  for (const [reply, expected] of [
    [encodeAuthorizationResult('identity', null), { ok: true, value: null }],
    [encodeAuthorizationFailure(failure), { ok: false, error: failure }],
  ] as const) {
    const result = await requestAuthorization(
      {
        async request(service, method, data, options) {
          assert.equal(service, authCenter)
          assert.equal(method, webAuthorizationMethod)
          assert.equal(options?.signal, signal)
          assert.ok(data)
          assert.deepEqual(decodeAuthorizationCommand(data), { action: 'identity', input })
          return reply
        },
      },
      'identity',
      input,
      signal,
    )
    assert.deepEqual(result, expected)
  }
})
test('Web and delegated clients reject malformed replies, preserving transport errors', async () => {
  const signal = AbortSignal.timeout(1000)
  const invalid = {
    async request() {
      return Buffer.from('{}')
    },
  }
  await assert.rejects(requestAuthorization(invalid, 'identity', { cookie: 'x' }), { code: 'INTERNAL' })
  await assert.rejects(accessVerifier(invalid)({ token: 't', scope: 'demo:read' }, signal), { code: 'INTERNAL' })
  const cause = new Error('transport failed')
  const offline = {
    async request(): Promise<never> {
      throw cause
    },
  }
  await assert.rejects(
    requestAuthorization(offline, 'revoke', { userId: 'dc4fedce-ea0f-4631-8d90-72de8acaea9e' }, signal),
    e => e === cause,
  )
  await assert.rejects(accessVerifier(offline)({ token: 't', scope: 'demo:read' }, signal), e => e === cause)
})
test('the authentication contract validates delegated identities independently of the MCP transport', async () => {
  const { accessIdentity } = await import('@9z/auth-center-shared/access')
  const caller = {
    userId: '29050931-dcc7-43cc-93e5-26c8086de6d9',
    authTime: 1,
    clientId: 'fixture',
    resource: 'https://site.test/mcp',
    grantId: 'current',
    scopes: ['blog:posts:read'],
  }
  assert.deepEqual(accessIdentity.parse(caller), caller)
  assert.equal(accessIdentity.safeParse({ ...caller, userId: 'invalid' }).success, false)
})
test('only absent Authorization can use a Web session', async () => {
  const { bearerToken } = await import('@9z/auth-center-shared/access')
  assert.equal(bearerToken(undefined), undefined)
  assert.equal(bearerToken(['bEArer a.b-c_d']), 'a.b-c_d')
  for (const values of [[], [''], ['Basic value'], ['Bearer a', 'Bearer b'], ['Bearer x, Bearer y']])
    assert.equal(bearerToken(values), null)
})

test('Web login needs a freshly verified identity when completing a browser challenge', () => {
  const flow = { challenge: 'a'.repeat(43), cookie: 'flow=fixture' }
  const identity = { userId: 'f9b14725-e533-411f-996a-202dd88c24d2', authTime: 1, credentialEpoch: null }
  const command = (action: string, input: object) =>
    decodeAuthorizationCommand(Buffer.from(JSON.stringify({ action, input })))
  assert.deepEqual(command('apply', { flow, identity }).input, { flow, identity })
  assert.throws(() => command('apply', { flow }))
  assert.throws(() => command('hold', { flow, identity }))
  assert.throws(() => command('inspect', { ...flow, requireVerified: true }))
})
