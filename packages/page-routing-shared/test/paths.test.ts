import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchesPageProviderPath, splitScopedPagePath } from '../dist/index.js'

test('splits a scoped path once while preserving the remaining segments', () => {
  assert.deepEqual(splitScopedPagePath('team.v2/catalog/users/%E7%94%A8'), {
    namespace: 'team.v2',
    path: 'catalog/users/%E7%94%A8',
  })
  for (const invalid of ['', 'team', '/users', 'team/', 'team//users', 'team/users/']) {
    assert.equal(splitScopedPagePath(invalid), undefined, invalid)
  }
})

test('provider chains match whole leading segments and leave a page path', () => {
  const path = 'team.v2/catalog/users/list'
  assert.equal(matchesPageProviderPath(path, ['team.v2']), true)
  assert.equal(matchesPageProviderPath(path, ['team.v2', 'catalog']), true)
  assert.equal(matchesPageProviderPath(path, ['team']), false)
  assert.equal(matchesPageProviderPath(path, ['catalog', 'team.v2']), false)
  assert.equal(matchesPageProviderPath(path, path.split('/')), false)
  assert.equal(matchesPageProviderPath(path, []), false)
  assert.equal(matchesPageProviderPath('team.v2/catalog/', ['team.v2', 'catalog']), false)
})
