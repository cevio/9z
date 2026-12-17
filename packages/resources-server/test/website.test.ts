import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, type Route } from 'playwright-core'
import { createAdminApp } from '@9z/admin-server'
import { createAuthCenterApp } from '@9z/auth-center-server'
import {
  authCenter,
  decodeAuthorizationResult,
  encodeAuthorizationCommand,
  webAuthorizationMethod,
} from '@9z/auth-center-shared'
import { AuthorizationScene } from '@9z/auth-center-shared/scene'
import type {} from '@9z/configs-shared'
import { homeContributions, listFrontNavigation, getHomeLayout, saveHomeLayout, getHomePreview } from '@9z/home-shared'
import { createHomeApp } from '@9z/home-server'
import { site, siteDefaults } from '@9z/home-shared/site'
import { createUserCenterApp } from '@9z/user-center-server'
import { startTestGateway } from '@9z/gateway-server/testing'
import { databaseUrl, startResources } from './support/application.ts'

test('resource directory, scoped grants and public views through Gateway', {
  skip: !databaseUrl,
  timeout: 120000,
}, async t => {
  const { app, db, registry, directory, cleanup } = await startResources(t)
  const { micro } = app.ctx
  const settings = app.ctx.businessConfigs
  const config = settings.definitions.find(def => def.key === 'home')
  assert.ok(config)
  const home = await createHomeApp(registry.address).start()
  cleanup.defer(() => home.stop())
  home.ctx.businessConfigs.apply(site, {
    ...siteDefaults,
    footer: '公共页脚示例',
    contactEmail: 'site@example.org',
    licenseName: '示例许可',
    licenseUrl: 'https://example.org/license',
    socialLinks: [{ title: '示例平台', url: 'https://example.org/contact' }],
  })
  const admin = await createAdminApp(registry.address).start()
  cleanup.defer(() => admin.stop())
  const auth = await createAuthCenterApp(registry.address).start()
  cleanup.defer(() => auth.stop())
  const users = await createUserCenterApp(registry.address).start()
  cleanup.defer(() => users.stop())
  const origin = await startTestGateway(registry.address, cleanup, directory)
  const session = async (userId: string) => {
    const checked = decodeAuthorizationResult(
      'check',
      await micro.request(
        authCenter,
        webAuthorizationMethod,
        encodeAuthorizationCommand('check', { cookie: '', scene: AuthorizationScene.Web }),
      ),
    )
    assert.ok(checked.ok && checked.value.kind === 'login_required')
    const identity = { userId, authTime: Date.now(), credentialEpoch: null }
    const applied = decodeAuthorizationResult(
      'apply',
      await micro.request(
        authCenter,
        webAuthorizationMethod,
        encodeAuthorizationCommand('apply', { flow: checked.value.flow, identity }),
      ),
    )
    assert.ok(applied.ok)
    const cookie = applied.value.headers?.['set-cookie']
      ?.find(line => line.startsWith('__Host-9z_session='))
      ?.split(';')[0]
    assert.ok(cookie)
    return cookie
  }
  const ownerId = randomUUID(),
    adminId = randomUUID(),
    namesakeId = randomUUID(),
    memberId = randomUUID()
  await db.query(
    `INSERT INTO users(id,email,password_hash,level,nick_name) VALUES
      ($1,'owner@example.org','fixture',1,'作者'),($2,'admin@example.org','fixture',2,'超级管理员'),
      ($3,'another@example.org','fixture',1,'作者'),($4,'member@example.org','fixture',0,NULL)`,
    [ownerId, adminId, namesakeId, memberId],
  )
  const owner = await session(ownerId),
    manager = await session(adminId)
  const get = (path: string, cookie = '') => fetch(origin + path, { headers: { cookie }, redirect: 'manual' })
  const root = '/control/resource/manage/directory'
  const post = (path: string, body: unknown, cookie = manager, headers: Record<string, string> = {}) =>
    fetch(`${origin}/-/resource/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, ...headers },
      body: JSON.stringify(body),
    })
  const manage = async (path: string, body: unknown, cookie = manager, status = 200) => {
    const res = await post(`manage/${path}`, body, cookie)
    const json = await res.json()
    assert.equal(res.status, status, path + JSON.stringify(json).slice(0, 250))
    return json.data
  }
  assert.equal((await get(`${root}/groups`)).status, 302)
  const denied = await get(`${root}/groups`, owner)
  assert.equal(denied.status, 403)
  assert.match(await denied.text(), /控制台菜单/u)
  const project = { slug: 'edu', name: '教育', supportsImages: false, themeColor: '#Ab19F2', previewLimit: 1 }
  const { id: a, themeColor } = await manage('groups/create', project)
  assert.equal(themeColor, '#ab19f2')
  const { id: b } = await manage('groups/create', { ...project, name: '影视', slug: 'film', supportsImages: true })
  const { id: c } = await manage('groups/create', { ...project, name: '不可见大组', slug: 'hidden', enabled: false })
  await manage('groups/create', project, manager, 409)
  await manage('groups/create', project, owner, 403)
  await manage('groups/list', { isAdmin: true }, owner, 400)
  await manage('groups/list', {}, '', 401)
  assert.equal((await post('manage/groups/create', project, manager, { origin: 'https://example.com' })).status, 403)
  const set = (projectId: string, permissions: string[], cookie = manager, status = 200) =>
    manage('members/save', { projectId, userId: ownerId, permissions }, cookie, status)
  await set(a, ['read', 'edit'])
  await set(b, ['read'])
  await set(c, ['read'], owner, 403)
  await manage('members/list', { projectId: a }, owner, 403)
  await manage('members/search', { projectId: a, keyword: 'owner' }, owner, 403)
  await manage('members/search', { projectId: a }, owner, 403)
  await manage('members/search', { projectId: a, level: 0 }, manager, 400)
  await manage('members/search', { projectId: a, keyword: 'abc\0' }, manager, 400)
  const administrators = [
    { userId: ownerId, nickname: '作者', email: 'owner@example.org', permissions: ['read', 'edit'] },
    { userId: namesakeId, nickname: '作者', email: 'another@example.org', permissions: [] },
  ]
  assert.deepEqual((await manage('members/list', { projectId: a })).items, [administrators[0]])
  administrators.sort((x, y) => x.userId.localeCompare(y.userId))
  assert.deepEqual((await manage('members/search', { projectId: a })).items, administrators)
  assert.deepEqual((await manage('members/search', { projectId: a, keyword: '作者' })).items, administrators)
  for (const [userId, keyword] of [
    [memberId, 'member@'],
    [adminId, 'admin@'],
  ] as const) {
    assert.deepEqual((await manage('members/search', { projectId: a, keyword })).items, [])
    await manage('members/save', { projectId: a, userId, permissions: ['read'] }, manager, 404)
  }
  const visible = await manage('groups/list', { size: 1 }, owner)
  assert.equal(visible.total, 2)
  assert.equal(visible.items.length, 1)
  const menu = await get(`${root}/groups`, owner)
  assert.equal(menu.status, 200)
  assert.doesNotMatch(await menu.text(), /不可见大组|成员权限|ownerId/u)
  assert.equal((await get(`${root}/entries?projectId=${c}`, owner)).status, 403)
  await manage('groups/read', { id: c }, owner, 403)
  assert.equal((await get(`${root}/groups?projectId=${c}`, owner)).status, 403)
  const cat = { projectId: a, slug: 'science', name: '科学' }
  const { id: k } = await manage('categories/create', cat)
  const { id: other } = await manage('categories/create', { ...cat, projectId: b })
  await manage('categories/create', { ...cat, slug: 'other', enabled: false }, owner, 403)
  const links = [
    { label: '官网', url: 'https://example.com/1' },
    { label: '备用网址', url: 'https://example.com/2' },
  ]
  const entry = { projectId: a, categoryId: k, title: '课程%_示例', links }
  await manage('entries/create', entry, owner, 403)
  const { id } = await manage('entries/create', { ...entry, enabled: false }, owner)
  const ref = { projectId: a, id }
  await manage('entries/update', { ...ref, title: '课程%_教程' }, owner)
  await manage('entries/update', { ...ref, categoryId: other }, owner, 404)
  await manage('entries/update', { ...ref, enabled: true }, owner, 403)
  await manage('entries/update', { ...ref, enabled: true })
  await manage('entries/update', { ...ref, enabled: false, title: '绕过' }, owner, 403)
  await manage('entries/update', { ...ref, title: '绕过' }, owner, 403)
  await manage('entries/update', ref, manager, 400)
  for (const patch of [
    { coverUrl: '/relative' },
    { links: [{ label: '链接', url: 'broken' }] },
    { title: '课程\0' },
    { links: [{ label: '入口\0', url: 'https://example.org' }] },
    { links: [{ label: '\ud800', url: 'https://example.org' }] },
    { title: '课程\ud800' },
  ]) {
    await manage('entries/update', { ...ref, ...patch }, manager, 400)
  }
  await t.test('invalid persisted links are a service failure, not an input error', async () => {
    await db.query("UPDATE resource_entries SET links='[]' WHERE id=$1", [id])
    try {
      await manage('entries/read', ref, manager, 503)
      assert.equal((await get(`${root}/entries?projectId=${a}`, manager)).status, 503)
    } finally {
      await db.query('UPDATE resource_entries SET links=$2 WHERE id=$1', [id, JSON.stringify(links)])
    }
  })
  await manage(
    'entries/update',
    { ...ref, links: [{ label: '错误', url: 'https://name:password@example.com' }] },
    manager,
    400,
  )
  await manage('entries/create', { ...entry, title: '课程abc教程', sortOrder: 2 })
  await t.test(
    'home selection reuses public ordering and preview limits, skipping disabled and empty sections',
    async () => {
      const directory = app.ctx.models.resourceDirectory
      const groups = await directory.homeGroups({}, { caller: null })
      assert.deepEqual(groups.map(g => g.id).sort(), [a, b].sort())
      const select = (id: string) => directory.home({ id }, { caller: null })
      assert.equal(await select(c), null)
      assert.deepEqual((await select(b))?.sections, [])
      const visible = () => select(a).then(data => data?.sections.flatMap(section => section.items.map(row => row.id)))
      assert.deepEqual(await visible(), [id])
      await manage('categories/update', { projectId: a, id: k, enabled: false })
      assert.deepEqual(await visible(), [])
      await manage('categories/update', { projectId: a, id: k, enabled: true })
      await manage('entries/update', { ...ref, enabled: false })
      assert.notDeepEqual(await visible(), [id])
      await manage('entries/update', { ...ref, enabled: true })
    },
  )
  await t.test(
    'group references keep their position across renames and withdrawals and use only public resources',
    async () => {
      const catalog = async () =>
        homeContributions(await listFrontNavigation(micro)).filter(b => b.namespace === 'resource')
      async function waitForTitle(expected?: string) {
        const timeout = AbortSignal.timeout(8000)
        for (;;) {
          const blocks = await catalog()
          if (blocks.find(block => block.id === a)?.title === expected) return blocks
          await delay(30, undefined, { signal: timeout })
        }
      }
      const blocks = await waitForTitle('教育')
      assert.deepEqual(blocks.map(b => b.id).sort(), [a, b].sort())
      const group = blocks.find(block => block.id === a)
      assert.ok(group)
      const homepage = async () => (await get('/')).text()
      const before = await getHomeLayout(micro)
      assert.deepEqual(before.blocks, [])
      const layout = blocks.map(({ namespace, id }) => ({ kind: 'rsc' as const, namespace, id }))
      assert.deepEqual(await saveHomeLayout(micro, { revision: before.revision, blocks: layout }), { revision: 1 })
      assert.deepEqual(settings.read(config), { limit: '沿用大组设置', order: '目录排序' })
      settings.apply(config, { limit: '2' })
      assert.match(await homepage(), /课程abc教程/u)
      settings.apply(config, { limit: '1', order: '最新添加' })
      const newest = await homepage()
      assert.match(newest, /课程abc教程/u)
      assert.doesNotMatch(newest, /课程%_教程/u)
      settings.apply(config, { limit: '沿用大组设置', order: '目录排序' })
      const initial = await homepage()
      assert.match(initial, /课程%_教程/u)
      assert.doesNotMatch(initial, /课程abc教程|影视|不可见大组/u)
      const preview = await getHomePreview(micro, group)
      assert.ok(preview.kind === 'groups')
      assert.deepEqual(
        preview.items.map(row => row.title),
        ['科学'],
      )
      assert.equal(preview.items[0].items.length, 1)
      const film = blocks.find(block => block.id === b)
      assert.ok(film)
      const coverUrl = 'https://example.com/cover.jpg'
      const direct = await manage('entries/create', {
        projectId: b,
        categoryId: other,
        title: '公开海报',
        coverUrl,
        links: [links[0]],
      })
      const cards = await getHomePreview(micro, film)
      assert.ok(cards.kind === 'groups')
      assert.deepEqual(cards.items[0].items, [
        { id: direct.id, title: '公开海报', cover: coverUrl, href: links[0].url },
      ])
      assert.match(await homepage(), /公开海报/u)
      await manage('groups/update', { id: b, supportsImages: false })
      assert.doesNotMatch(await homepage(), /cover\.jpg/u)
      await manage('groups/update', { id: b, supportsImages: true })
      await manage('entries/delete', { projectId: b, id: direct.id })
      await assert.rejects(getHomePreview(micro, { ...group, id: c }), { code: 'NOT_FOUND' })
      await manage('groups/update', { id: a, name: '教育精选' })
      await waitForTitle('教育精选')
      assert.match(await homepage(), /教育精选/u)
      await manage('groups/update', { id: a, enabled: false })
      await waitForTitle()
      assert.doesNotMatch(await homepage(), /课程%_教程/u)
      await manage('groups/update', { id: a, name: '教育', enabled: true })
      await waitForTitle('教育')
      assert.deepEqual((await getHomeLayout(micro)).blocks, layout)
      assert.match(await homepage(), /课程%_教程/u)
      assert.deepEqual(await saveHomeLayout(micro, { revision: 1, blocks: [] }), { revision: 2 })
    },
  )
  const publicUrl = '/resource/view/edu'
  for (const url of [
    '/resource/edu',
    '/resource/view/edu?q=%00',
    `${publicUrl}/science?page=01`,
    `${publicUrl}?q=a&q=b`,
    `${publicUrl}/x/y`,
    '/resource/view/hidden',
  ]) {
    assert.equal((await get(url)).status, 404, url)
  }
  const response = await get(publicUrl)
  const html = await response.text()
  assert.equal(response.status, 200, html.slice(0, 300))
  assert.match(html, /好资源/u)
  assert.match(html, /课程%_教程/u)
  assert.doesNotMatch(html, /课程abc教程/u)
  assert.match(html, /index, follow/u)
  assert.match(html, /rel="canonical"/u)
  assert.match(html, /property="og:type"/u)
  const checkFooter = (source: string) => {
    const footer = source.match(/<footer\b[^>]*>.*?<\/footer>/su)?.[0]
    assert.ok(footer)
    assert.ok(footer.includes('©') && footer.includes(siteDefaults.name), 'shared site copyright')
    assert.match(footer, /公共页脚示例/u)
    assert.match(footer, /mailto:site@example.org/u)
    assert.match(footer, /href="#top"[^>]*>返回顶部/u)
    assert.ok(source.includes('id="top"'))
    assert.doesNotMatch(footer, /好内容，值得遇见|资源入口由发布者提供/u)
  }
  checkFooter(html)
  const search = await (await get(`${publicUrl}/science?q=%25_`)).text()
  assert.match(search, /课程%_教程/u)
  assert.match(search, /noindex, follow/u)
  assert.doesNotMatch(search, /课程abc教程/u)
  checkFooter(search)
  const beyondLastPage = `${publicUrl}/science?page=99`
  assert.equal((await get(beyondLastPage)).status, 200)
  assert.deepEqual((await (await post('public/links', ref, '')).json()).data, links)
  await t.test('live authorization, the control shell and the public directory in Chrome', async t => {
    const changeLevel = (level: number) =>
      fetch(`${origin}/-/user-center/users/level`, {
        method: 'PATCH',
        headers: { cookie: manager, 'content-type': 'application/json' },
        body: JSON.stringify({ userId: ownerId, level }),
      })
    assert.equal((await changeLevel(0)).status, 200)
    assert.deepEqual(
      (await manage('members/search', { projectId: a })).items.map((u: { userId: string }) => u.userId),
      [namesakeId],
    )
    const inactive = await manage('members/list', { projectId: a })
    assert.deepEqual(inactive.items, [])
    assert.equal(inactive.total, 0)
    assert.deepEqual((await manage('members/search', { projectId: a, keyword: 'owner' })).items, [])
    await set(a, ['read'], manager, 404)
    await set(a, [], manager, 404)
    const denied = await get(`${root}/groups`, owner)
    assert.equal(denied.status, 403)
    assert.doesNotMatch(await denied.text(), /控制台菜单|sidebar-inset|owner@example/u)
    await manage('groups/list', {}, owner, 403)
    await manage('entries/create', { ...entry, enabled: false }, owner, 403)
    assert.equal((await changeLevel(1)).status, 200)
    assert.deepEqual((await manage('members/list', { projectId: a })).items[0].permissions, ['read', 'edit'])
    assert.equal((await manage('groups/list', {}, owner)).total, 2)
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
      page.setDefaultTimeout(9000)
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message.slice(0, 200)))
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const radixIcon = async (selector: string) => {
        const icon = page.locator(`${selector} svg`).first()
        assert.equal(await icon.getAttribute('viewBox'), '0 0 15 15', selector)
        assert.equal(await icon.getAttribute('aria-hidden'), 'true', selector)
      }
      const visit = async (path: string, cookie = '') => {
        await page.context().setExtraHTTPHeaders(cookie ? { cookie } : {})
        return page.goto(origin + path, { waitUntil: 'networkidle' })
      }
      await t.test('the home canvas and preview dialog show the chosen group before saving', async () => {
        await visit('/control/overview', manager)
        await button('添加内容').first().click()
        await button('教育').click()
        const canvas = page.getByRole('region', { name: '首页画布' })
        const dialog = page.getByRole('dialog', { name: '首页预览' })
        for (const scope of [canvas, dialog]) {
          if (scope === dialog) await button('预览').click()
          const group = scope.getByRole('region', { name: '教育', exact: true })
          const more = group.getByRole('link', { name: '查看全部' })
          assert.equal(await more.getAttribute('href'), publicUrl)
          assert.equal(await more.getAttribute('target'), '_blank')
          assert.ok(await group.getByRole('link', { name: '课程%_教程' }).isVisible())
          assert.equal(await group.getByText('课程abc教程').count(), 0)
        }
        assert.deepEqual((await getHomeLayout(micro)).blocks, [])
      })
      assert.equal((await visit('/resource/view/absent'))?.status(), 404)
      const missing = page.getByRole('heading', { name: '这个资源栏目暂时找不到了' })
      assert.equal(await missing.evaluate(element => element.getBoundingClientRect().top), 367)
      assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex, nofollow')
      assert.equal((await visit(publicUrl))?.status(), 200)
      const styles = await page.evaluate(
        () =>
          Array.from(document.styleSheets).filter(sheet =>
            Array.from(sheet.cssRules).some(rule => rule.cssText.includes('.resources-page')),
          ).length,
      )
      assert.equal(styles, 1, 'the two RSC entries should publish the same resource stylesheet once')
      const search = page.getByPlaceholder('搜索资源，找到想要的')
      assert.equal(await search.getAttribute('data-slot'), 'input')
      assert.equal(await page.locator('.resources-page [data-slot="card"]').count(), 1)
      assert.equal(await page.locator('.resources-search').evaluate(element => element.clientWidth), 420)
      await radixIcon('header')
      await radixIcon('#categories')
      await radixIcon('[role="article"]')
      await radixIcon('footer a[href="#top"]')
      await radixIcon('footer a[href^="mailto:"]')
      await radixIcon('footer a[href$="/license"]')
      await radixIcon('footer a[href$="/contact"]')
      await page.setViewportSize({ width: 1440, height: 480 })
      await page.getByRole('contentinfo').getByRole('link', { name: '返回顶部' }).click()
      await page.waitForFunction(() => location.hash === '#top' && window.scrollY === 0)
      await page.setViewportSize({ width: 1440, height: 960 })
      const open = button('选择入口').first()
      let spinnerViewBox: string | null = null
      await page.route(
        '**/-/resource/public/links',
        async route => {
          spinnerViewBox = await page.getByRole('status', { name: '加载中' }).getAttribute('viewBox')
          await route.fulfill({ status: 404 })
        },
        { times: 1 },
      )
      await open.click()
      await page.getByText('入口暂时无法打开，请关闭后重试。').waitFor()
      assert.equal(spinnerViewBox, '0 0 15 15')
      await button('关闭').click()
      await open.click()
      const dialog = page.getByRole('dialog')
      await dialog.getByText('备用网址', { exact: true }).waitFor()
      await radixIcon('[role="dialog"] a[data-slot="item"]')
      assert.deepEqual(
        await dialog.locator('a').evaluateAll(nodes => nodes.map(n => n.getAttribute('href'))),
        links.map(link => link.url),
      )
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => document.activeElement?.textContent?.trim() === '选择入口')
      await search.fill('教程')
      await search.press('Enter')
      await page.waitForURL(/\?q=/u)
      await page.getByText('课程%_教程', { exact: true }).first().waitFor()
      await button('清空关键词').click()
      await page.waitForURL(origin + publicUrl)
      await page.setViewportSize({ width: 390, height: 844 })
      await visit(beyondLastPage)
      assert.equal(await page.locator('[data-slot="pagination"] [aria-current]').count(), 0)
      assert.match((await page.getByRole('link', { name: '上一页' }).getAttribute('href')) ?? '', /page=1&size=20/u)
      await visit(`${publicUrl}?q=无匹配项`)
      await radixIcon('[data-slot="empty-icon"]')
      await radixIcon('[aria-label="清空关键词"]')
      await visit(`${publicUrl}/science?page=1&size=1&q=教程`)
      await radixIcon('[aria-label="下一页"]')
      await radixIcon('[data-slot="select-trigger"]')
      assert.ok(await page.getByRole('contentinfo').getByText('返回顶部').isVisible())
      await page.getByRole('link', { name: '下一页' }).click()
      await page.waitForURL(url => url.searchParams.get('page') === '2' && url.searchParams.get('q') === '教程')
      await page.getByText('课程abc教程', { exact: true }).waitFor()
      await page.getByRole('combobox', { name: '每页显示数量' }).click()
      await radixIcon('[data-slot="select-item-indicator"]')
      await page.getByRole('option', { name: '每页 6 条', exact: true }).click()
      await page.waitForURL(url => url.searchParams.get('size') === '6' && url.searchParams.get('q') === '教程')
      assert.equal(new URL(page.url()).searchParams.get('page'), '1')
      await button('选择入口').first().click()
      await dialog.getByText('备用网址', { exact: true }).waitFor()
      assert.equal(await dialog.evaluate(element => element.clientWidth), 374)
      await page.keyboard.press('Escape')
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      await page.setViewportSize({ width: 1440, height: 960 })
      assert.equal((await visit('/control/overview', owner))?.status(), 403)
      const resourceMenu = page
        .getByRole('navigation', { name: '控制台菜单' })
        .getByRole('button', { name: '资源', exact: true })
      assert.equal(await resourceMenu.locator('svg.lucide-folder-open').count(), 1)
      if ((await resourceMenu.getAttribute('aria-expanded')) === 'false') await resourceMenu.click()
      await page.getByRole('link', { name: '大组', exact: true }).click()
      await page.waitForURL(`${origin + root}/groups`)
      await button('查看 · 教育').waitFor()
      assert.equal(await page.locator('.resources-page').count(), 0)
      assert.equal(await button('新建大组').count(), 0)
      const groupLink = page.getByRole('link', { name: '教育', exact: true })
      assert.equal(await groupLink.getAttribute('href'), `${root}/categories?projectId=${a}`)
      await groupLink.click()
      const categoryLink = page.getByRole('link', { name: '科学', exact: true })
      assert.equal(await categoryLink.getAttribute('href'), `${root}/entries?projectId=${a}&categoryId=${k}`)
      await categoryLink.click()
      await page.waitForURL(`${origin + root}/entries?projectId=${a}&categoryId=${k}`, { waitUntil: 'networkidle' })
      await button('新增资源').click()
      await page.getByLabel('资源标题', { exact: true }).fill('仅后台可见')
      await page.getByLabel('入口名称', { exact: true }).fill('主入口')
      await button('确认创建').click()
      const linkUrl = page.getByLabel('入口地址', { exact: true })
      await page.getByText('请使用不含账号密码的 HTTP(S) 地址。').waitFor()
      assert.equal(await linkUrl.evaluate(el => document.activeElement === el), true)
      await linkUrl.fill('https://example.org/path')
      assert.equal(await page.getByRole('switch').isDisabled(), true)
      await page.route('**/entries/read', route => route.fulfill({ status: 503, json: { error: '读取失败' } }), {
        times: 1,
      })
      await button('确认创建').click()
      await button('重新读取').click()
      await button('编辑 · 仅后台可见').waitFor()
      assert.equal((await manage('entries/list', { projectId: a, query: '仅后台可见' })).total, 1)
      await button('查看 · 课程%_教程').click()
      assert.ok(await page.getByLabel('资源标题', { exact: true }).isDisabled())
      await page.keyboard.press('Escape')
      await visit(`${root}/groups`, manager)
      await button('更多 · 教育').click()
      await page.getByRole('menuitem', { name: '删除大组' }).click()
      await button('确认').click()
      await button('管理下级分类').waitFor()
      await button('成员权限 · 教育').click()
      const memberSearch = dialog.getByRole('searchbox')
      const granted = dialog.getByRole('button', { name: /作者.*owner@example\.org/u })
      const unassigned = dialog.getByRole('button', { name: /作者.*another@example\.org/u })
      const checkActions = async (mobile: boolean) => {
        const footer = dialog.locator('[data-slot="dialog-footer"]')
        assert.deepEqual(await footer.getByRole('button').allTextContents(), ['关闭', '保存权限', '撤销权限'])
        const save = await button('保存权限').boundingBox()
        const revoke = button('撤销权限')
        const box = await revoke.boundingBox()
        assert.ok(box && save)
        assert.ok(mobile ? box.y >= save.y + save.height : box.x >= save.x + save.width)
        assert.equal(await revoke.getAttribute('data-variant'), 'outline')
        assert.ok(await revoke.evaluate(el => Number.parseFloat(getComputedStyle(el).borderTopWidth) > 0))
      }
      await unassigned.click()
      assert.equal(await button('撤销权限').count(), 0)
      await granted.hover()
      assert.equal(await unassigned.getAttribute('aria-pressed'), 'true')
      assert.equal(await unassigned.locator('svg[aria-hidden="true"]').count(), 1)
      assert.equal(await granted.getAttribute('aria-pressed'), 'false')
      assert.equal(await granted.locator('svg').count(), 0)
      const tabs = dialog.getByRole('tablist', { name: '账号范围' })
      const searchWidth = await dialog
        .locator('[data-slot="input-group"]')
        .evaluate(el => el.getBoundingClientRect().width)
      assert.equal(searchWidth, await tabs.evaluate(el => el.getBoundingClientRect().width))
      assert.equal(await page.getByRole('checkbox', { name: '查看', exact: true }).isChecked(), false)
      await dialog.getByRole('tab', { name: '已授权管理员' }).click()
      await unassigned.waitFor({ state: 'hidden' })
      await granted.waitFor()
      await memberSearch.fill('作者')
      await unassigned.waitFor()
      await granted.click()
      const identity = dialog.locator('legend')
      assert.match((await identity.textContent()) ?? '', /作者\s*owner@example\.org/u)
      await page.getByRole('checkbox', { name: '分类', exact: true }).click()
      await button('保存权限').click()
      await dialog.getByText('已保存该账号的组内权限。').waitFor()
      assert.ok((await manage('members/list', { projectId: a })).items[0].permissions.includes('category'))
      await checkActions(false)
      await button('撤销权限').click()
      const revoke = page.getByRole('alertdialog')
      assert.match((await revoke.textContent()) ?? '', /作者.*owner@example\.org/u)
      await revoke.getByRole('button', { name: '取消' }).click()
      await memberSearch.fill('member@')
      await dialog.getByText('没有匹配的管理员').waitFor()
      assert.equal(await button('member@example.org').count(), 0)
      await memberSearch.clear()
      await granted.waitFor()
      await page.getByRole('checkbox', { name: '设置', exact: true }).click()
      assert.equal((await changeLevel(0)).status, 200)
      await button('保存权限').click()
      await dialog.getByText(/该账号不在管理员名单中/u).waitFor()
      assert.equal(await identity.count(), 0)
      await dialog.getByText('暂无已授权管理员').waitFor()
      assert.equal((await changeLevel(1)).status, 200)
      assert.deepEqual((await manage('members/list', { projectId: a })).items[0].permissions, [
        'read',
        'category',
        'edit',
      ])
      await page.keyboard.press('Escape')
      await page.setViewportSize({ width: 390, height: 844 })
      await visit(`${root}/groups`, manager)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      await button('更多 · 教育').click()
      await page.getByRole('menuitem', { name: '成员权限' }).click()
      await granted.waitFor()
      await unassigned.waitFor()
      await granted.click()
      await checkActions(true)
      assert.ok(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth))
      await db.query(
        `WITH readers AS (
          INSERT INTO users(id,email,password_hash,level)
          SELECT gen_random_uuid(), 'reader' || n || '@example.org', 'fixture', 1 FROM generate_series(1,10) n
          RETURNING id
        )
        INSERT INTO resource_members(project_id,user_id,permissions) SELECT $1,id,ARRAY['read'] FROM readers`,
        [a],
      )
      const lastGrant = await manage('members/list', { projectId: a, page: 2 })
      assert.equal(lastGrant.total, 11)
      await dialog.getByRole('tab', { name: '已授权管理员' }).click()
      await dialog.getByRole('navigation', { name: '成员分页' }).getByRole('button', { name: '下一页' }).click()
      const panel = dialog.getByRole('tabpanel')
      const rows = panel.getByRole('button')
      await panel.getByText(lastGrant.items[0].email, { exact: true }).click()
      assert.equal(await rows.count(), 1)
      await button('撤销权限').click()
      await revoke.getByRole('button', { name: '确认撤销' }).click()
      await dialog.getByText('已撤销该账号的组内权限。').waitFor()
      await rows.nth(9).waitFor()
      assert.equal(await rows.count(), 10)
      await dialog.getByRole('tab', { name: '全部管理员' }).click()
      const first = await manage('members/search', { projectId: a })
      const keyword = first.items[0].email
      await dialog.getByText(keyword, { exact: true }).waitFor()
      await dialog.getByRole('button', { name: '下一页' }).click()
      await dialog.getByRole('button', { name: '上一页' }).waitFor()
      await panel.getByRole('button').first().click()
      await page.getByRole('checkbox', { name: '查看', exact: true }).check()
      await page.getByRole('checkbox', { name: '设置', exact: true }).check()
      // Finish an earlier save after the search has already reset the page cursor.
      let hold!: (route: Route) => void
      const saving = new Promise<Route>(resolve => {
        hold = resolve
      })
      await page.route('**/members/save', hold, { times: 1 })
      await button('保存权限').click()
      const pendingSave = await saving
      await memberSearch.fill(keyword)
      await dialog.getByText(keyword, { exact: true }).waitFor()
      const refreshed = page.waitForResponse('**/members/search')
      await pendingSave.continue()
      assert.deepEqual((await refreshed).request().postDataJSON(), { projectId: a, keyword })
      await dialog.getByText(keyword, { exact: true }).waitFor()
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  })
  await t.test('the administrator directory pages through all accounts without requiring a grant', async () => {
    const first = await manage('members/search', { projectId: c })
    assert.equal(first.items.length, 10)
    const last = await manage('members/search', { projectId: c, after: first.after })
    assert.equal(last.after, null)
    const all = [...first.items, ...last.items]
    const admins = await db.query('SELECT id FROM users WHERE level = 1 ORDER BY id')
    assert.deepEqual(
      all.map(member => member.userId),
      admins.rows.map(row => row.id),
    )
    assert.ok(all.every(member => !member.permissions.length))
    assert.equal(all.filter(member => member.nickname === null).length, 10)
  })
  const huge = Array.from({ length: 8 }, (_, i) => ({
    label: String(i),
    url: `https://example.com/${'测'.repeat(2010)}`,
    description: '\u0001'.repeat(160),
  }))
  const big = {
    ...entry,
    links: huge,
    description: '\u0001'.repeat(1000),
    coverUrl: `https://example.com/${'测'.repeat(2010)}`,
    title: '大'.repeat(160),
  }
  assert.ok(Buffer.byteLength(JSON.stringify(big)) > 65536)
  const large = await manage('entries/create', big)
  assert.deepEqual((await manage('entries/read', { ...ref, id: large.id })).links, huge)
  await manage('categories/delete', { projectId: a, id: k }, manager, 409)
  await manage('groups/delete', { id: a }, manager, 409)
  await set(a, ['read', 'toggle'])
  await manage('entries/update', { ...ref, title: '禁止' }, owner, 403)
  await manage('categories/update', { projectId: a, id: k, enabled: false }, owner)
  assert.equal((await get(`${publicUrl}/science`)).status, 404)
  assert.equal((await post('public/links', ref, '')).status, 404)
  await manage('categories/update', { projectId: a, id: k, enabled: true }, owner)
  await set(a, ['read', 'delete'])
  await manage('entries/delete', ref, owner, 403)
  await set(a, [])
  await manage('entries/update', { ...ref, title: '已撤销' }, owner, 403)
  assert.equal((await manage('groups/list', {}, owner)).total, 1)
  await set(c, ['read', 'settings', 'category', 'edit', 'toggle', 'delete'])
  await manage('groups/delete', { id: c }, owner, 403)
  await manage('groups/delete', { id: c })
  assert.equal((await db.query('select count(*)::int n from resource_members where project_id=$1', [c])).rows[0].n, 0)
  await set(b, [])
  assert.equal((await get(`${root}/groups`, owner)).status, 403)
  assert.equal((await get(publicUrl)).status, 200)
  await t.test('concurrent category creation counts disabled records under the parent lock', async () => {
    await db.query(
      `insert into resource_categories(id,project_id,slug,name,description,enabled,sort_order,created_at,updated_at)
   select gen_random_uuid(),$1,'cat-'||n,'name','',false,n,now(),now() from generate_series(1,62) as n`,
      [b],
    )
    const responses = await Promise.all(
      ['first', 'second'].map(slug => post('manage/categories/create', { ...cat, slug, projectId: b })),
    )
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 409])
    assert.equal((await manage('categories/list', { projectId: b })).total, 64)
  })
  await t.test('large previews defer multi-link details without dropping entries', async () => {
    await manage('groups/update', { id: b, previewLimit: 12 })
    await db.query('UPDATE resource_categories SET enabled=true WHERE project_id=$1', [b])
    const result = await db.query(
      `INSERT INTO resource_entries(id,category_id,title,description,links,enabled,sort_order,created_at,updated_at)
    SELECT gen_random_uuid(),c.id,'示例'||n,'',$2::jsonb,true,n,now(),now()
    FROM resource_categories c CROSS JOIN generate_series(1,12) n WHERE project_id=$1 RETURNING id`,
      [b, JSON.stringify(huge)],
    )
    assert.equal(result.rows.length, 64 * 12)
    assert.ok(Buffer.byteLength(JSON.stringify(huge)) * result.rows.length > 16 * 1024 * 1024)
    const page = await get('/resource/view/film')
    assert.equal(page.status, 200)
    const content = await page.text()
    assert.doesNotMatch(content, /测测测/u)
    assert.equal(content.match(/data-resource-layout="poster"/gu)?.length, 64 * 12)
    const details = await post('public/links', { projectId: b, id: result.rows[0].id }, '')
    assert.deepEqual((await details.json()).data, huge)
  })
  await home.stop()
  const withoutHome = await get(`${publicUrl}?q=%25_`)
  assert.equal(withoutHome.status, 200)
  assert.match(await withoutHome.text(), /课程%_教程/u)
})
