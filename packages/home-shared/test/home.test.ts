import { introduction, onSiteSaved, notifySiteSaved, siteDefaults } from '@9z/home-shared/site'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RpcError } from '@ainess/rpc'
import { decodeJson, encodeJson } from '@9z/gateway-shared'
import { homeSections, homePreviewSchema } from '@9z/home-shared/home-layout'
import {
  decodeFrontNavigation,
  encodeFrontNavigation,
  frontNavigationListMethod,
  homeService,
  homeLayoutSchema,
  homePageSchema,
  homeContributions,
  listFrontNavigation,
  optionalFrontNavigation,
  registerFrontNavigation,
  resolveHomeAccount,
  type FrontNavigation,
} from '../dist/index.js'
const target = { moduleId: 'blog', buildId: 'build-1', entryId: 'page' }

test('a resolved build requires its saved block id and previews only carry public presentation data', () => {
  const ref = { kind: 'rsc', namespace: 'blog', target }
  const page = (entry: object) => homePageSchema.safeParse({ site: siteDefaults, links: [], blocks: [entry] }).success
  assert.equal(page(ref), false)
  assert.equal(page({ ...ref, id: 'current' }), true)
  assert.equal(page({ ...ref, id: 'current', input: {} }), false)
  const video = { kind: 'gallery', format: 'video', items: [{ src: '/-/provider/file?id=1' }] }
  const groups = {
    kind: 'groups',
    more: { title: '全部', href: '/directory' },
    items: [{ title: '分组', href: '/group', items: [{ id: 'one', title: '资源', href: 'https://example.org' }] }],
  }
  assert.ok(homePreviewSchema.safeParse(video).success)
  assert.ok(homePreviewSchema.safeParse(groups).success)
  for (const item of [{ ...video.items[0], owner: 'x' }, { src: 'javascript:a()' }, { src: '//unsafe' }])
    assert.equal(homePreviewSchema.safeParse({ ...video, items: [item] }).success, false)
  assert.equal(
    homePreviewSchema.safeParse({
      ...groups,
      items: [{ ...groups.items[0], items: [{ id: 'one', title: '标题', href: 'javascript:a()' }] }],
    }).success,
    false,
  )
})

test('site settings publish text-only sharing metadata', () => {
  assert.equal('shareImage' in siteDefaults, false)
})

test('the Home service owns publication', () => assert.equal(homeService, 'home'))
test('snapshot updates coalesce in flight and abort cancels backoff', async () => {
  const { createPublication } = await import('@9z/home-shared/publisher')
  const lifetime = new AbortController()
  function deferred() {
    let resolve!: () => void
    const promise = new Promise<void>(accept => {
      resolve = accept
    })
    return { promise, resolve }
  }
  const started = deferred()
  const release = deferred()
  const done = deferred()
  let count = 0
  const refresh = createPublication(async () => {
    count++
    if (count === 1) {
      started.resolve()
      await release.promise
      return true
    }
    done.resolve()
    return false
  }, lifetime.signal)
  const first = refresh()
  await started.promise
  const pending = refresh()
  refresh()
  release.resolve()
  await done.promise
  lifetime.abort()
  await Promise.all([first, pending])
  assert.equal(count, 2)
})
test('a provider can publish several blocks on one build and withdraw them without a stale write', async () => {
  const { reconcileHome } = await import('@9z/home-shared/publisher')
  const build = { ...target, moduleId: 'example' }
  let snapshot: FrontNavigation = { namespace: 'example', revision: 3, entries: [] }
  let writes = 0
  const client = {
    async request(_service: string, method: string, data?: Uint8Array) {
      if (method === frontNavigationListMethod) return encodeJson([snapshot])
      assert.ok(data)
      snapshot = decodeFrontNavigation(data)
      writes++
      return encodeJson(null)
    },
  }
  const publish = (titles: string[], ...versions: string[]) =>
    reconcileHome(
      client,
      build,
      () => titles.map((title, index) => ({ id: String(index), title, rsc: build })),
      async () => new Set(versions),
      new AbortController().signal,
    )
  assert.equal(await publish(['one', 'two'], 'old', build.buildId), false)
  assert.equal(await publish(['one', 'two'], build.buildId), true)
  assert.equal(await publish(['one', 'two'], build.buildId), true)
  assert.equal(writes, 1)
  assert.equal(snapshot.revision, 4)
  assert.equal(snapshot.entries.length, 2)
  assert.equal(await publish([], build.buildId), true)
  assert.equal(snapshot.revision, 5)
  assert.deepEqual(snapshot.entries, [])
})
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
test('没有展示内容时省略整行，联系方式可以独立显示', () => {
  assert.equal(introduction(siteDefaults), undefined)
  assert.equal(introduction({ ...siteDefaults, slogan: '  ', description: '\n' }), undefined)
  assert.deepEqual(introduction({ ...siteDefaults, contactEmail: 'guest@example.org' }), {
    slogan: '',
    description: '',
    contactEmail: 'guest@example.org',
    socialLinks: [],
  })
})
test('同源编辑器只接收新版站点资料，忽略乱序、重放和无效数据', { timeout: 3000 }, async t => {
  const names: string[] = []
  await new Promise<void>(resolve => {
    const close = onSiteSaved(info => {
      names.push(info.name)
      if (info.name === '最后') resolve()
    })
    assert.ok(close)
    t.after(close)
    notifySiteSaved({ ...siteDefaults, name: '当前' }, 2)
    notifySiteSaved({ ...siteDefaults, name: '迟到' }, 1)
    notifySiteSaved({ ...siteDefaults, name: '重复' }, 2)
    notifySiteSaved({ ...siteDefaults, name: '无效', privacyUrl: 'javascript:alert(1)' }, 3)
    notifySiteSaved({ ...siteDefaults, name: '最后' }, 3)
  })
  assert.deepEqual(names, ['当前', '最后'])
})
test('站点介绍只能单独占一行，布局只存唯一引用，不能复制设置或嵌到栏里', () => {
  const intro = { kind: 'site-intro' } as const
  const text = { kind: 'paragraph', text: '手写内容' } as const
  const rows = [text, intro, text]
  const valid = (blocks: unknown[]) => homeLayoutSchema.safeParse({ revision: 0, blocks }).success
  assert.equal(valid(rows), true)
  assert.deepEqual(homeSections(rows), [[text], [intro], [text]])
  assert.equal(valid([intro, text, intro]), false)
  assert.equal(valid([{ ...intro, slogan: '标语' }]), false)
  assert.equal(
    valid([
      {
        kind: 'columns',
        columns: [
          { width: 50, blocks: [intro] },
          { width: 50, blocks: [] },
        ],
      },
    ]),
    false,
  )
})
test('服务预览只接收已发布目标的只读列表，失败时可独立降级且取消会向上传递', async () => {
  const { getHomePreview } = await import('@9z/home-shared')
  const ref = { namespace: 'blog', id: 'latest-posts', rsc: target }
  const signal = new AbortController().signal
  const item = { title: '文章', href: '/blog/posts/one', publishedAt: '2026-12-16T08:00:00.000Z' }
  const list = {
    kind: 'list',
    more: { title: '全部', href: '/blog/home' },
    empty: '暂无日志。',
    items: [
      { ...item, summary: '公开摘要' },
      { ...item, href: '/blog/posts/two' },
    ],
  }
  const good = {
    async request(service: string, method: string, data?: Uint8Array, options?: { signal?: AbortSignal }) {
      assert.equal(service, 'blog')
      assert.equal(method, 'navigation.home.preview')
      assert.equal(options?.signal, signal)
      assert.deepEqual(data && decodeJson(data), { id: ref.id, target })
      return encodeJson(list)
    },
  }
  assert.deepEqual(await getHomePreview(good, ref, { signal }), list)
  for (const value of [
    { ...list, more: { title: '无效地址', href: 'javascript:void(0)' } },
    { ...list, items: [{ ...item, summary: '  ' }] },
    { ...list, items: [{ ...item, content: '不传正文' }] },
    { ...list, html: '<b>' },
  ]) {
    await assert.rejects(
      getHomePreview(
        {
          async request() {
            return encodeJson(value)
          },
        },
        ref,
      ),
    )
  }
  const cancelled = AbortSignal.abort()
  await assert.rejects(
    getHomePreview(
      {
        async request() {
          throw cancelled.reason
        },
      },
      ref,
      { signal: cancelled },
    ),
    { name: 'AbortError' },
  )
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
  const sample = { revision: 0, blocks: [ref] }
  assert.equal(homeLayoutSchema.safeParse({ ...sample, title: '旧站名', footer: '' }).success, false)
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
  const layout = {}
  const check = (block: unknown, valid: boolean) => {
    const page = { ...layout, blocks: [block] }
    assert.equal(homeLayoutSchema.safeParse({ ...page, revision: 1 }).success, valid)
    assert.equal(homePageSchema.safeParse({ ...page, site: siteDefaults, links: [] }).success, valid)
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

test('optional navigation tolerates an unavailable Home but honors cancellation and invalid replies', async () => {
  const missing = {
    async request(): Promise<Uint8Array> {
      throw new RpcError('UNAVAILABLE', 'Home offline')
    },
  }
  const controller = new AbortController()
  const { signal } = controller
  assert.deepEqual(await optionalFrontNavigation(missing, { signal }), [])
  await assert.rejects(listFrontNavigation(missing, { signal }), { code: 'UNAVAILABLE' })
  await assert.rejects(optionalFrontNavigation({ request: async () => encodeJson({}) }, { signal }), {
    name: 'ZodError',
  })
  controller.abort()
  await assert.rejects(optionalFrontNavigation(missing, { signal }), { name: 'AbortError' })
})
