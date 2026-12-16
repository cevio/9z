import { test } from 'node:test'
import assert from 'node:assert/strict'
import { consentOptions, validateSelection } from '../dist/models/consent.js'
const read = { scope: 'blog:read', title: '查看', description: '文章', delegable: true, risk: 'normal' } as const
const groups = [
  {
    namespace: 'blog',
    title: '博客',
    revision: 1,
    permissions: [
      read,
      { ...read, scope: 'blog:edit' },
      { ...read, scope: 'blog:delete', risk: 'high' as const },
      { ...read, scope: 'blog:admin', delegable: false },
    ],
  },
]
const requested = groups[0].permissions.map(item => item.scope)
test('live delegation keeps an approved high-risk scope independently of checkbox defaults', async () => {
  const { delegablePermissions } = await import('../dist/models/consent.js')
  const granted = ['blog:delete', 'blog:admin', 'blog:old']
  assert.deepEqual(delegablePermissions(groups, granted).available, ['blog:delete'])
  assert.deepEqual(delegablePermissions([], granted).available, [])
  assert.deepEqual(delegablePermissions(groups, []).available, [])
})
test('omitting scope shows every delegable binding and only preselects normal permissions', () => {
  const { groups: shown, available, selected } = consentOptions(groups)
  assert.deepEqual(available, ['blog:read', 'blog:edit', 'blog:delete'])
  assert.deepEqual(
    shown[0].permissions.map(item => item.scope),
    available,
  )
  assert.deepEqual(selected, ['blog:read', 'blog:edit'])
  assert.equal(validateSelection(['blog:delete'], available, available), true)
  const previous = ['blog:read', 'blog:delete', 'blog:lost']
  assert.deepEqual(consentOptions(groups, undefined, previous).selected, ['blog:read'])
})
test('reviewing the same request keeps only still available manual selections, including high risk', () => {
  const review = ['blog:delete', 'blog:lost', 'blog:admin']
  assert.deepEqual(consentOptions(groups, undefined, ['blog:read'], review).selected, ['blog:delete'])
  assert.deepEqual(consentOptions(groups, undefined, ['blog:read'], []).selected, [])
})
test('a high-risk only account can choose a permission but starts with nothing selected', () => {
  const options = consentOptions([{ ...groups[0], permissions: groups[0].permissions.filter(p => p.risk === 'high') }])
  assert.deepEqual(options.available, ['blog:delete'])
  assert.deepEqual(options.selected, [])
})
test('consent narrows a request to current delegable bindings, and remembers previous omissions', () => {
  assert.deepEqual(consentOptions(groups, requested).selected, ['blog:read', 'blog:edit'])
  assert.deepEqual(consentOptions(groups, requested, ['blog:delete', 'blog:lost']).selected, ['blog:delete'])
  assert.deepEqual(consentOptions(groups, ['blog:read', 'blog:admin']).available, ['blog:read'])
  assert.deepEqual(consentOptions(groups, [], ['blog:read']).available, [])
})
test('consent rejects empty, duplicate, forged, newly added and withdrawn selections', () => {
  const shown = ['blog:read', 'blog:edit']
  for (const selected of [[], ['blog:read', 'blog:read'], ['blog:delete'], ['blog:edit'], ['blog:new']]) {
    assert.equal(validateSelection(selected, shown, ['blog:read', 'blog:new']), false)
  }
  assert.equal(validateSelection(['blog:read'], shown, shown), true)
})
test('only registered HTTPS and loopback callbacks can receive an authorization code', async () => {
  const { callback, redirectMatches } = await import('../dist/models/oauth.model.js')
  for (const url of [
    'http://site.test',
    'https://bad.example#fragment',
    'http://localhost.example',
    'javascript:alert(1)',
    'https://user@host.test',
  ])
    assert.equal(callback.safeParse(url).success, false)
  assert.ok(redirectMatches('http://127.0.0.1:1234/cb', 'http://127.0.0.1:3232/cb'))
  assert.equal(redirectMatches('https://site.test/cb', 'https://site.test/cb?x=1'), false)
  assert.equal(redirectMatches('http://127.0.0.1:1234/cb', 'http://127.0.0.1:3232/change'), false)
})
