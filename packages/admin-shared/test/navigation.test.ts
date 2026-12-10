import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  adminNavigationSchema,
  decodeAdminNavigation,
  encodeAdminNavigation,
  encodeAdminNavigationList,
  listAdminNavigation,
  registerAdminNavigation,
  type AdminNavigation,
} from '../dist/index.js'

const manifest: AdminNavigation = {
  namespace: 'blog',
  revision: 1,
  entries: [{ id: 'articles', title: 'Articles', path: 'posts/%252f' }],
}

test('navigation keeps relative paths verbatim and rejects traversal and duplicate IDs', () => {
  assert.deepEqual(decodeAdminNavigation(encodeAdminNavigation(manifest)), manifest)
  assert.equal(adminNavigationSchema.parse({ ...manifest, namespace: '_blog' }).namespace, '_blog')
  for (const path of ['', '/posts', 'posts/%2e%2e', 'a\\b', 'posts?draft=true', 'posts#settings']) {
    assert.equal(
      adminNavigationSchema.safeParse({
        ...manifest,
        entries: [{ ...manifest.entries[0], path }],
      }).success,
      false,
      path,
    )
  }
  assert.equal(
    adminNavigationSchema.safeParse({
      ...manifest,
      entries: [manifest.entries[0], manifest.entries[0]],
    }).success,
    false,
  )
})

test('both navigation helpers use the control namespace and pass caller options through', async () => {
  const signal = new AbortController().signal
  const calls: unknown[][] = []
  const client: Parameters<typeof registerAdminNavigation>[0] = {
    async request(service, method, bytes, options) {
      calls.push([service, method, bytes && decodeAdminNavigation(bytes), options])
      return method === '~.navigation.list' ? encodeAdminNavigationList([manifest]) : new Uint8Array()
    },
  }
  await registerAdminNavigation(client, manifest, { signal })
  assert.deepEqual(await listAdminNavigation(client, { signal }), [manifest])
  assert.deepEqual(calls, [
    ['control', '~.navigation.publish', manifest, { signal }],
    ['control', '~.navigation.list', undefined, { signal }],
  ])
})
