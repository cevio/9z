import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeJson, encodeJson } from '@9z/gateway-shared'
import {
  decodeFrontNavigation,
  encodeFrontNavigation,
  frontNavigationListMethod,
  homeService,
  homeLayoutSchema,
  homeContributions,
  listFrontNavigation,
  registerFrontNavigation,
  type FrontNavigation,
} from '../dist/index.js'
const target = { moduleId: 'blog', buildId: 'build-1', entryId: 'page' }

test('the Home service owns publication', () => assert.equal(homeService, 'home'))
test('home content is plain data and service references never carry rendering instructions', () => {
  const ref = { kind: 'rsc', namespace: 'blog', id: 'current' }
  const sample = { revision: 0, title: '站点', footer: '', blocks: [ref] }
  assert.deepEqual(homeLayoutSchema.parse(sample), sample)
  for (const block of [
    { ...ref, buildId: 'injected' },
    { ...ref, text: 'override' },
    { kind: 'paragraph', text: '  ' },
    { kind: 'heading', text: 'Title', html: '<script>bad</script>' },
    { kind: 'link', text: 'test', href: 'JaVaScRiPt:alert(1)' },
    { kind: 'link', text: 'test', href: '//other.test/path' },
    { kind: 'image', src: '/\\other.test/file.png', alt: 'test' },
  ])
    assert.equal(homeLayoutSchema.safeParse({ ...sample, blocks: [block] }).success, false)
  assert.equal(homeLayoutSchema.safeParse({ ...sample, blocks: [ref, ref] }).success, false)
  const published = { id: 'current', title: '动态', rsc: target, path: 'current' }
  const source = { namespace: 'blog', revision: 1, entries: [published] }
  assert.deepEqual(homeContributions([source]), [{ namespace: 'blog', ...published }])
  assert.deepEqual(homeContributions([{ ...source, namespace: 'other' }]), [])
  assert.deepEqual(homeContributions([{ ...source, entries: [published, published] }]), [])
})

test('navigation uses the known RPC operations and carries empty withdrawal revisions', async () => {
  const snapshot: FrontNavigation = {
    namespace: 'blog',
    revision: 2,
    entries: [
      { id: 'article', title: '文章', path: 'posts/%2F//special', order: 2 },
      { id: 'new', title: '精选', rsc: target },
    ],
  }
  const withdrawal = { ...snapshot, revision: 3, entries: [] }
  assert.deepEqual(decodeFrontNavigation(encodeFrontNavigation(withdrawal)), withdrawal)
  assert.throws(() => encodeFrontNavigation({ ...snapshot, entries: [{ id: 'missing', title: '缺少目标' }] }))
  const sent: unknown[] = []
  const client = {
    async request(service: string, method: string, bytes?: Uint8Array, options?: unknown) {
      sent.push({ service, method, body: bytes && decodeJson(bytes), options })
      return encodeJson(method === frontNavigationListMethod ? [snapshot] : null)
    },
  }
  const options = { timeoutMs: 100 }
  await registerFrontNavigation(client, withdrawal, options)
  assert.deepEqual(await listFrontNavigation(client, options), [snapshot])
  assert.deepEqual(sent, [
    { service: 'home', method: 'navigation.home.publish', body: withdrawal, options },
    { service: 'home', method: 'navigation.home.list', body: undefined, options },
  ])
})
