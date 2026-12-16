import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeJson, encodeJson } from '@9z/gateway-shared'
import { homeSections } from '@9z/home-shared/home-layout'
import {
  decodeFrontNavigation,
  encodeFrontNavigation,
  frontNavigationListMethod,
  homeService,
  homeLayoutSchema,
  homePageSchema,
  homeContributions,
  listFrontNavigation,
  registerFrontNavigation,
  resolveHomeAccount,
  type FrontNavigation,
} from '../dist/index.js'
const target = { moduleId: 'blog', buildId: 'build-1', entryId: 'page' }

test('the Home service owns publication', () => assert.equal(homeService, 'home'))
test('sections keep text, column rows and independent service slots in authored order', () => {
  const heading = { kind: 'heading', text: '标题' } as const
  const line = { kind: 'paragraph', text: '正文' } as const
  const link = { kind: 'link', href: '/', text: '链接' } as const
  const columns = { kind: 'columns' } as const
  const service = { kind: 'rsc' } as const
  const rows = [heading, line, link, columns, service, line, heading, link]
  assert.deepEqual(homeSections(rows), [[heading, line, link], [columns], [service], [line], [heading, link]])
  assert.deepEqual(homeSections([]), [])
})
test('a known account can be previewed without a second lookup or a logout action', async () => {
  const { homeMemberProfile } = await import('@9z/home-shared')
  const email = 'reader@example.org'
  const profile = { email, avatarUrl: null, profileHref: '/user-center/profile' }
  assert.deepEqual(homeMemberProfile({ email, nick_name: '读者', avatar_url: '/reader.jpg' }), {
    ...profile,
    name: '读者',
    avatarUrl: '/reader.jpg',
  })
  assert.deepEqual(homeMemberProfile({ email, nick_name: null, avatar_url: null }), { ...profile, name: 'reader' })
})
test('homepage account is resolved for one request independently of the public layout', async () => {
  const signal = new AbortController().signal
  const calls: unknown[] = []
  const client = {
    async request(service: string, method: string, data?: Uint8Array, options?: unknown) {
      const input = data && decodeJson(data)
      calls.push({ service, method, input, options })
      if (calls.length === 1) return encodeJson(null)
      return encodeJson({ nick_name: null, avatar_url: null, email: 'reader@example.org' })
    },
  }
  const guest = { kind: 'guest', loginHref: '/auth-center/start?scene=web' }
  assert.deepEqual(await resolveHomeAccount(client, '', { signal }), guest)
  assert.equal(calls.length, 0)
  assert.deepEqual(await resolveHomeAccount(client, 'test=expired', { signal }), guest)
  assert.deepEqual(await resolveHomeAccount(client, 'test=member', { signal }), {
    kind: 'member',
    name: 'reader',
    avatarUrl: null,
    email: 'reader@example.org',
    profileHref: '/user-center/profile',
    logoutHref: '/-/auth-center/logout?scene=web',
  })
  assert.deepEqual(
    calls,
    ['test=expired', 'test=member'].map(cookie => ({
      service: 'user-center',
      method: 'users.account',
      input: { cookie },
      options: { signal },
    })),
  )
  const controller = new AbortController()
  const interrupted = {
    async request(): Promise<never> {
      controller.abort()
      throw controller.signal.reason
    },
  }
  await assert.rejects(resolveHomeAccount(interrupted, 'test=abort', { signal: controller.signal }), {
    name: 'AbortError',
  })
})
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

test('column rows share the same content contract in drafts and resolved pages', () => {
  const paragraph = { kind: 'paragraph', text: '第一栏' }
  const link = { kind: 'link', text: '文章', href: '/blog' }
  const col = { width: 50, blocks: [paragraph, link] }
  const row = { kind: 'columns', columns: [col, { width: 50, blocks: [] }] }
  const layout = { title: '站点', footer: '' }
  const check = (block: unknown, valid: boolean) => {
    const page = { ...layout, blocks: [block] }
    assert.equal(homeLayoutSchema.safeParse({ ...page, revision: 1 }).success, valid)
    assert.equal(homePageSchema.safeParse({ ...page, links: [] }).success, valid)
  }
  check(row, true)
  for (const count of [3, 4]) check({ ...row, columns: Array(count).fill({ ...col, width: 100 / count }) }, true)
  for (const columns of [
    [col],
    Array(5).fill({ ...col, width: 20 }),
    [col, { ...col, width: 25 }],
    [
      { ...col, width: 0 },
      { ...col, width: 100 },
    ],
    [col, { ...col, key: 2 }],
  ])
    check({ ...row, columns }, false)
  for (const block of [
    row,
    { kind: 'rsc', namespace: 'blog', id: 'current' },
    { kind: 'rsc', namespace: 'blog', target },
    { ...link, href: 'javascript:alert(1)' },
    { ...paragraph, text: '' },
  ])
    check({ ...row, columns: [col, { ...col, blocks: [block] }] }, false)
})
