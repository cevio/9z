import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalogFor, commonCatalog } from '@9z/user-center-shared/scopes'

const read = { scope: 'blog:read', title: '查看', description: '查看草稿', risk: 'normal', delegable: true } as const
const edit = { ...read, scope: 'blog:edit' }
const current = { namespace: 'blog', revision: 2, title: '博客', permissions: [read, edit] }

test('permission ownership is determined by the entire namespace before the first colon', async () => {
  const { scopeNamespace, groupScopes } = await import('@9z/user-center-shared/scopes')
  assert.equal(scopeNamespace('blog:posts:read'), 'blog')
  assert.equal(scopeNamespace('blog-admin:read'), 'blog-admin')
  assert.deepEqual(
    [...groupScopes(['blog:posts:read', 'blog-admin:read', 'blog:posts:write'])],
    [
      ['blog', ['blog:posts:read', 'blog:posts:write']],
      ['blog-admin', ['blog-admin:read']],
    ],
  )
})

test('a service owns its entire snapshot, including an explicit withdrawal', () => {
  const parse = catalogFor('blog')
  assert.deepEqual(parse.parse(current), current)
  assert.ok(parse.safeParse({ ...current, permissions: [] }).success)
  assert.equal(catalogFor('home').safeParse(current).success, false)
  for (const scope of ['home:read', 'blog:*', 'blog:read admin', 'blog:edit', 'blog:']) {
    assert.equal(parse.safeParse({ ...current, permissions: [{ ...read, scope }, edit] }).success, false)
  }
})

test('rolling upgrades only expose matching semantics, never merge conflicting revisions or roll back', () => {
  const previous = { ...current, revision: 1, permissions: [read] }
  assert.deepEqual(commonCatalog([previous, current], current)?.permissions, [read])
  assert.deepEqual(
    commonCatalog([current, { ...previous, permissions: [{ ...read, risk: 'high' }] }], current)?.permissions,
    [],
  )
  assert.equal(commonCatalog([previous], current), null)
  assert.equal(commonCatalog([], current), null)
  assert.throws(() => commonCatalog([{ ...current, permissions: [] }], current))
})
test('user scope queries are internal, cancellable and keep unavailable accounts distinct', async () => {
  const { getUserScopes } = await import('@9z/user-center-shared/scopes')
  const signal = new AbortController().signal
  assert.equal(
    await getUserScopes(
      {
        async *stream(service, method, _data, options) {
          assert.equal(service, 'user-center')
          assert.equal(method, 'users.permissions')
          assert.equal(options?.signal, signal)
          yield new TextEncoder().encode('nu')
          yield new TextEncoder().encode('ll')
        },
      },
      '22cdf3ef-a5d5-4191-80b9-63b38457b662',
      ['blog:read'],
      { signal },
    ),
    null,
  )
})

test('the internal consent request sends verified identity and candidate scopes without forwarding cookies', async () => {
  const { getConsentAccount } = await import('@9z/user-center-shared/scopes')
  const userId = '22cdf3ef-a5d5-4191-80b9-63b38457b662'
  const signal = new AbortController().signal
  const result = { email: 'reader@example.org', groups: [current] }
  assert.deepEqual(
    await getConsentAccount(
      {
        async *stream(service, method, data, options) {
          assert.equal(service, 'user-center')
          assert.equal(method, 'users.consent')
          assert.equal(options?.signal, signal)
          assert.deepEqual(JSON.parse(new TextDecoder().decode(data)), {
            userId,
            candidates: ['blog:read', 'blog:edit'],
          })
          yield new TextEncoder().encode(JSON.stringify(result))
        },
      },
      userId,
      ['blog:read', 'blog:edit'],
      { signal },
    ),
    result,
  )
})
