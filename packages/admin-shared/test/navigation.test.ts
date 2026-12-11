import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  adminNavigationSchema,
  adminPagePath,
  decodeAdminNavigation,
  encodeAdminNavigation,
  encodeAdminNavigationList,
  listAdminNavigation,
  registerAdminNavigation,
  type AdminNavigation,
} from '../dist/index.js'

const articles = { id: 'articles', title: 'Articles', path: 'posts/%252f' }
const manifest: AdminNavigation = {
  namespace: 'blog',
  revision: 1,
  entries: [articles],
}
const folder = { id: 'content', title: 'Content', order: 2, children: [articles] }

test('delegated navigation links keep their published paths under /control', () => {
  assert.equal(adminPagePath('user-center', 'users/list'), '/control/user-center/users/list')
  assert.equal(adminPagePath(manifest.namespace, articles.path), '/control/blog/posts/%252f')
})

test('navigation keeps relative paths verbatim and rejects invalid links', () => {
  assert.deepEqual(decodeAdminNavigation(encodeAdminNavigation(manifest)), manifest)
  assert.equal(adminNavigationSchema.parse({ ...manifest, namespace: '_blog' }).namespace, '_blog')
  for (const path of ['', '/posts', 'posts/%2e%2e', 'a\\b', 'posts?draft=true', 'posts#settings']) {
    assert.equal(
      adminNavigationSchema.safeParse({
        ...manifest,
        entries: [{ ...articles, path }],
      }).success,
      false,
      path,
    )
  }
})

test('navigation accepts top-level links, a folder with one child, and a withdrawal', () => {
  const link = { id: 'overview', title: 'Overview', path: 'overview', order: 1 }
  const snapshot = { ...manifest, entries: [link, folder] }
  assert.deepEqual(decodeAdminNavigation(encodeAdminNavigation(adminNavigationSchema.parse(snapshot))), snapshot)
  const withdrawal = { ...manifest, revision: 2, entries: [] }
  assert.deepEqual(decodeAdminNavigation(encodeAdminNavigation(withdrawal)), withdrawal)
})

test('navigation preserves icon names on top-level links and folders', () => {
  const link = { id: 'overview', title: 'Overview', path: 'overview', icon: 'layout-grid' }
  const snapshot = { ...manifest, entries: [link, { ...folder, icon: 'users' }] }
  assert.deepEqual(decodeAdminNavigation(encodeAdminNavigation(adminNavigationSchema.parse(snapshot))), snapshot)
  assert.equal(
    adminNavigationSchema.safeParse({ ...manifest, entries: [{ ...link, icon: 'future-icon' }] }).success,
    true,
  )
})

test('navigation IDs are unique across links and folders in a service snapshot', () => {
  for (const entries of [
    [articles, articles],
    [articles, folder],
    [{ ...folder, id: articles.id }],
    [folder, { ...folder, id: 'more' }],
    [{ ...folder, children: [articles, articles] }],
  ]) {
    assert.equal(adminNavigationSchema.safeParse({ ...manifest, entries }).success, false)
  }
})

test('navigation rejects both destinations and children, deeper levels, and old fields', () => {
  for (const entry of [
    { ...folder, path: 'content' },
    { ...folder, children: [] },
    { ...folder, children: [{ ...articles, path: '/posts' }] },
    { ...folder, children: [{ ...articles, icon: 'file-text' }] },
    { ...folder, children: [{ id: 'nested', title: 'Nested', children: [articles] }] },
    { ...articles, icon: 42 },
    { ...articles, group: 'Content' },
    { ...articles, permission: 'posts.write' },
  ]) {
    assert.equal(
      adminNavigationSchema.safeParse({ ...manifest, entries: [entry] }).success,
      false,
      JSON.stringify(entry),
    )
  }
})

test('both navigation helpers use the control namespace and pass caller options through', async () => {
  const signal = new AbortController().signal
  const calls: unknown[][] = []
  const client: Parameters<typeof registerAdminNavigation>[0] = {
    async request(service, method, bytes, options) {
      calls.push([service, method, bytes && decodeAdminNavigation(bytes), options])
      return bytes === undefined ? encodeAdminNavigationList([manifest]) : new Uint8Array()
    },
  }
  await registerAdminNavigation(client, manifest, { signal })
  assert.deepEqual(await listAdminNavigation(client, { signal }), [manifest])
  assert.deepEqual(calls, [
    ['control', 'navigation.publish', manifest, { signal }],
    ['control', 'navigation.list', undefined, { signal }],
  ])
})
