import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { createAdminApp } from '@9z/admin-server'
import { createAuthCenterApp } from '@9z/auth-center-server'
import {
  authCenter,
  decodeAuthorizationResult,
  encodeAuthorizationCommand,
  webAuthorizationMethod,
} from '@9z/auth-center-shared'
import { AuthorizationScene } from '@9z/auth-center-shared/scene'
import { createHomeApp } from '@9z/home-server'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigCenterServer } from '@ainess/config-center-server'
import { RegistryServer } from '@ainess/registry-server'
import { RpcServer } from '@ainess/rpc'
import pg from 'pg'
import { createBlogApp } from '@9z/blog-server'
import { createUserCenterApp } from '@9z/user-center-server'
import { createConfigsApp } from '@9z/configs-server'
import { startTestGateway } from '@9z/gateway-server/testing'
import { chromium } from 'playwright-core'
import { setTimeout as wait } from 'node:timers/promises'
import { getHomeLayout, registerFrontNavigation, resolveHome } from '@9z/home-shared'
import { publishConfigs } from '@9z/configs-shared'
import { site } from '@9z/home-shared/site'

const databaseUrl = process.env.CONFIGS_PG_TEST_URL
const host = '127.0.0.1'

async function setup(t: TestContext) {
  const cleanup = new AsyncDisposableStack()
  t.after(() => cleanup.disposeAsync())
  const schema = `settings_${randomUUID().replaceAll('-', '')}`
  const db = new pg.Client({ connectionString: databaseUrl })
  await db.connect()
  cleanup.defer(() => db.end())
  await db.query(`CREATE SCHEMA "${schema}"`)
  cleanup.defer(async () => {
    await db.query(`DROP SCHEMA "${schema}" CASCADE`)
  })
  const directory = await mkdtemp(join(tmpdir(), '9z-config-web-'))
  cleanup.defer(() => rm(directory, { recursive: true, force: true }))
  const socket = join(directory, 'redis.sock')
  const clusterNodes = process.env.CONFIGS_TEST_REDIS_NODES
  if (!clusterNodes) {
    const redis = spawn('redis-server', [
      '--port',
      '0',
      '--unixsocket',
      socket,
      '--save',
      '',
      '--appendonly',
      'no',
      '--dir',
      directory,
    ])
    cleanup.defer(async () => {
      if (redis.exitCode !== null || redis.signalCode !== null) return
      const exited = once(redis, 'exit')
      redis.kill()
      await exited
    })
    await new Promise<void>((resolve, reject) => {
      redis.once('error', reject)
      redis.once('exit', code => reject(new Error(`Redis exited before listening: ${code}`)))
      redis.stdout.setEncoding('utf8').on('data', (line: string) => {
        if (line.includes('ready to accept connections')) resolve()
      })
    })
  }
  const config = clusterNodes ? { startupNodes: JSON.parse(clusterNodes) } : { path: socket }
  await writeFile(join(directory, 'redis.config.yaml'), JSON.stringify(config))
  await writeFile(
    join(directory, 'typeorm.config.yaml'),
    JSON.stringify({ url: databaseUrl, schema, synchronize: true }),
  )
  const listener = createServer().listen(0, host)
  await once(listener, 'listening')
  const address = listener.address()
  if (!address || typeof address === 'string') throw new Error('No TCP address')
  await new Promise<void>(resolve => listener.close(() => resolve()))
  await writeFile(
    join(directory, 'gateway.config.yaml'),
    JSON.stringify({
      mcp: { origin: `http://${host}:${address.port}` },
      http: { port: address.port, uploadDirectory: join(directory, 'uploads') },
    }),
  )
  await writeFile(
    join(directory, 'user-center.config.yaml'),
    JSON.stringify({
      verification: { secret: randomUUID() },
      smtp: { host, port: 1025, tls: 'none', from: { address: 'hello@example.org' } },
    }),
  )
  const registry = await RegistryServer.listen({ host, port: 0 })
  cleanup.defer(() => registry.close())
  const center = await ConfigCenterServer.listen({ directory, registry: registry.address, host, port: 0 })
  cleanup.defer(() => center.close())
  await db.query(`SET search_path TO ${schema}`)
  return { db, registry, cleanup, directory }
}

test('registered providers, Gateway SSR, isolated form saves and live updates', {
  skip: !databaseUrl,
  timeout: 75000,
}, async t => {
  const { db, registry, cleanup, directory } = await setup(t)
  const app = await createConfigsApp(registry.address).start()
  cleanup.defer(() => app.stop())
  const { micro } = app.ctx
  const home = await createHomeApp(registry.address).start()
  cleanup.defer(() => home.stop())
  const admin = await createAdminApp(registry.address).start()
  cleanup.defer(() => admin.stop())
  const auth = await createAuthCenterApp(registry.address).start()
  cleanup.defer(() => auth.stop())
  const users = await createUserCenterApp(registry.address).start()
  cleanup.defer(() => users.stop())
  const blog = await createBlogApp(registry.address).start()
  cleanup.defer(() => blog.stop())
  const origin = await startTestGateway(registry.address, cleanup, directory)
  const request = (path: string, init: RequestInit = {}) => fetch(origin + path, { redirect: 'manual', ...init })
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
  const userId = randomUUID()
  await db.query(
    "INSERT INTO users(id,email,password_hash,level,nick_name) VALUES($1,'reader@example.org','fixture',2,'作者')",
    [userId],
  )
  const cookie = await session(userId)
  const url = '/control/configs/settings'
  const action = '/-/configs/settings'
  const headers = { cookie }
  const write = (payload: unknown, from = origin) =>
    request(action, {
      method: 'PUT',
      headers: {
        cookie,
        origin: from,
        'sec-fetch-site': from === origin ? 'same-origin' : 'cross-site',
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
  const caller = { userId, isSuperAdmin: true }
  const directoryList = () => app.ctx.models.configDirectory.list(null, { caller })
  for (let i = 0; i < 100 && (await directoryList()).length < 4; i++) await wait(50)
  const records = await directoryList()
  assert.deepEqual(
    records.map(r => `${r.definition.namespace}.${r.definition.key}`),
    ['blog.friendLinks', 'blog.reading', 'home.site', 'user-center.users'],
  )
  await assert.rejects(publishConfigs(micro, { ...site, title: 'unverified' }, { signal: AbortSignal.timeout(3000) }), {
    code: 'INVALID_ARGUMENT',
  })
  await t.test('only verified definitions can retry while an older replica lacks configs.describe', async () => {
    const legacy = await RpcServer.listen({ host, port: 0, methods: [] })
    const registration = { ...legacy.address, services: [site.namespace] }
    const { discovery } = app.ctx.registryClient
    try {
      await discovery.register(registration)
      const options = { signal: AbortSignal.timeout(3000) }
      await assert.rejects(publishConfigs(micro, site, options), { code: 'UNAVAILABLE' })
      await assert.rejects(publishConfigs(micro, { ...site, title: 'unverified' }, options), {
        code: 'INVALID_ARGUMENT',
      })
    } finally {
      await discovery.unregister(registration)
      await legacy.close()
    }
    await publishConfigs(micro, site, { signal: AbortSignal.timeout(3000) })
  })
  assert.equal((await request('/configs/settings', { headers })).status, 404)
  for (const path of ['/config/watch', '/configs/publish', '/configs/describe'])
    assert.equal((await request(`/-/configs${path}`, { headers })).status, 404)
  assert.equal((await request(url)).status, 302)
  assert.equal(
    (
      await request(action, {
        method: 'PUT',
        headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
        body: '{}',
      })
    ).status,
    401,
  )
  assert.equal((await write({}, 'https://outside.invalid')).status, 403)
  const html = await request(url, { headers })
  assert.equal(html.status, 200)
  const source = await html.text()
  for (const title of ['文章与评论', '友链', '网站名称', '用户列表', '全部来源'])
    assert.ok(source.includes(title), title)
  const replica = await createBlogApp(registry.address).start()
  cleanup.defer(() => replica.stop())
  const comments = (instance: typeof blog) => instance.ctx.businessConfigs.read(records[1].definition).comments
  const changed = async (check: () => boolean) => {
    for (let n = 0; n < 100 && !check(); n++) await wait(50)
    assert.ok(check())
  }
  assert.equal(comments(blog), true)
  assert.match(source, /<div(?=[^>]*data-slot="sidebar")(?=[^>]*data-state="expanded")/u)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  cleanup.defer(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1357, height: 1050 } })
  const [name, value] = cookie.split('=')
  await page
    .context()
    .addCookies([{ name, value, url: origin.replace('http:', 'https:'), secure: true, httpOnly: true }])
  type SidebarSampleWindow = typeof window & { sidebarWidths: number[] }
  await page.addInitScript(() => {
    const widths: number[] = []
    Object.assign(window, { sidebarWidths: widths })
    function sample() {
      const panel = document.querySelector('[data-slot="sidebar-gap"]')
      const width = panel?.getBoundingClientRect().width
      if (width && widths.at(-1) !== width) widths.push(width)
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  const assertCollapsed = async () => {
    const widths = await page.evaluate(() => (window as SidebarSampleWindow).sidebarWidths)
    assert.deepEqual(widths, [48])
  }
  const errors: string[] = []
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => {
    if (msg.type() === 'error' || msg.type() === 'warning') errors.push(msg.text())
  })
  const panel = page.locator('[data-slot="sidebar"][data-state]')
  const toggle = page.locator('[data-slot="sidebar-trigger"]')
  const navigate = async (path: string, state: string) => {
    await page.locator(`a[data-sidebar="menu-button"][href="${path}"]`).click()
    await page.waitForURL(origin + path, { waitUntil: 'networkidle' })
    await page.locator(`a[data-sidebar="menu-button"][href="${path}"][aria-current="page"]`).waitFor()
    await page.locator(`[data-slot="sidebar"][data-state="${state}"]`).waitFor()
  }
  await page.goto(`${origin}/control/overview`, { waitUntil: 'networkidle' })
  assert.equal(await panel.getAttribute('data-state'), 'expanded')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('添加内容').click()
  await button('站点介绍').click()
  const intro = page.locator('[data-kind=site-intro]')
  assert.equal(await intro.getByRole('link', { name: '前往站点设置' }).getAttribute('href'), url)
  await button('预览').click()
  const blank = page.getByRole('dialog')
  await blank.waitFor()
  assert.equal(await blank.locator('li[data-kind], [aria-label=站点介绍], [aria-label=正文区块] > li').count(), 0)
  await page.keyboard.press('Escape')
  await blank.waitFor({ state: 'hidden' })
  const preference = async () =>
    (await page.context().cookies(origin)).find(c => c.name === 'sidebar_state')?.value ?? null
  assert.equal(await preference(), null)
  await navigate(url, 'expanded')
  assert.equal(await preference(), null)
  const collapse = async () => {
    await toggle.click()
    assert.equal(await preference(), 'false')
    await page.waitForFunction(
      () => document.querySelector('[data-slot="sidebar-gap"]')?.getBoundingClientRect().width === 48,
    )
    await page.evaluate(() => ((window as SidebarSampleWindow).sidebarWidths.length = 0))
  }
  await collapse()
  await navigate('/control/overview', 'collapsed')
  await assertCollapsed()
  await navigate(url, 'collapsed')
  await assertCollapsed()
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await panel.getAttribute('data-state'), 'collapsed')
  await assertCollapsed()
  const additional = {
    namespace: 'control-tools',
    revision: 1,
    entries: [
      { id: 'notes', title: '笔记', path: 'notes?tab=new#top', order: 110 },
      { id: 'projects', title: '项目', path: 'projects', order: 20 },
    ],
  }
  await registerFrontNavigation(micro, additional)
  const siteMenu = page.getByRole('menuitem')
  const menuLinks = () =>
    siteMenu.evaluateAll(items => items.map(item => [item.textContent, item.getAttribute('href')]))
  for (const path of ['/control/overview', '/control/user-center/users/list', '/control/blog/manage/posts', url]) {
    const response = await request(path, { headers: { cookie: `${cookie}; sidebar_state=false` } })
    const html = await response.text()
    assert.ok(/<div(?=[^>]*data-slot="sidebar")(?=[^>]*data-state="collapsed")/u.test(html), path)
    assert.ok(!html.includes(cookie))
    await page.goto(origin + path, { waitUntil: 'networkidle' })
    assert.equal(await panel.getAttribute('data-state'), 'collapsed', path)
    await assertCollapsed()
    await button('个人网站').click()
    await siteMenu.first().waitFor()
    assert.deepEqual(
      await menuLinks(),
      [
        ['首页', '/'],
        ['项目', '/control-tools/projects'],
        ['博客', '/blog/home'],
        ['笔记', '/control-tools/notes?tab=new#top'],
      ],
      path,
    )
    assert.equal(await page.locator('[role=menuitem]:not([target="_blank"])').count(), 0)
    if (path === '/control/blog/manage/posts') {
      const [front] = await Promise.all([
        page.waitForEvent('popup'),
        page.getByRole('menuitem', { name: '博客' }).click(),
      ])
      await front.waitForURL(`${origin}/blog/home`)
      await front.getByRole('navigation', { name: '博客导航' }).waitFor()
      await front.close()
      assert.equal(page.url(), origin + path)
    } else {
      await page.keyboard.press('Escape')
    }
    await siteMenu.first().waitFor({ state: 'hidden' })
  }
  await registerFrontNavigation(micro, { ...additional, revision: 2, entries: [] })
  await page.reload({ waitUntil: 'networkidle' })
  await button('个人网站').click()
  await siteMenu.first().waitFor()
  assert.deepEqual(await menuLinks(), [
    ['首页', '/'],
    ['博客', '/blog/home'],
  ])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+b')
  assert.equal(await preference(), 'true')
  await navigate('/control/overview', 'expanded')
  // The user can toggle the current page after the next Flight has already read its cookie.
  await page.route(
    origin + url,
    async route => {
      const response = await route.fetch()
      await collapse()
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await navigate(url, 'collapsed')
  await assertCollapsed()
  await page.keyboard.press('Control+b')
  assert.equal(await preference(), 'true')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await panel.getAttribute('data-state'), 'expanded')
  const directoryNav = page.getByRole('navigation', { name: '配置目录' })
  await directoryNav.waitFor()
  await page.getByRole('heading', { name: '站点设置' }).waitFor()
  const input = page.getByLabel('网站名称', { exact: true })
  const save = async () => {
    const result = page.waitForResponse(origin + action)
    await button('保存更改').click()
    assert.equal((await result).status(), 200)
    await page
      .getByRole('status')
      .getByText('已保存', { exact: true })
      .or(page.getByText('已保存', { exact: true }))
      .first()
      .waitFor()
  }
  assert.equal(await page.getByRole('tablist').count(), 0)
  const title = page.getByLabel('首页标题', { exact: true })
  const top = async (control: typeof input) => (await control.boundingBox())?.y
  assert.equal(await top(input), await top(title))
  assert.ok(await button('保存更改').getByText('更改', { exact: true }).isVisible())
  await page.setViewportSize({ width: 940, height: 900 })
  assert.equal(await panel.getAttribute('data-state'), 'expanded')
  assert.equal(await directoryNav.isVisible(), false)
  await page.getByRole('button', { name: '选择配置' }).waitFor()
  await toggle.click()
  await directoryNav.waitFor()
  assert.equal(await panel.getAttribute('data-state'), 'collapsed')
  await toggle.click()
  await page.setViewportSize({ width: 1357, height: 1050 })
  await directoryNav.waitFor()
  await input.fill('')
  await button('保存更改').click()
  await page.getByText('请填写网站名称。').waitFor()
  await input.fill('订阅站点')
  await page.getByLabel('网站标语', { exact: true }).fill('从设置读取的标语。')
  await page.getByLabel('网站描述', { exact: true }).fill('这是一段可公开的介绍。')
  await page.getByLabel('建站日期', { exact: true }).fill('2020-11-30')
  await page.getByLabel('公开联系邮箱', { exact: true }).fill('contact@example.org')
  await page.getByLabel('网站正式地址', { exact: true }).fill('https://site.example.org')
  await page.getByLabel('分享标题', { exact: true }).fill('分享站点信息')
  await page.getByLabel('分享摘要', { exact: true }).fill('站点分享摘要')
  await page.getByLabel('版权所有者', { exact: true }).fill('测试作者')
  await page.getByLabel('版权起始年份', { exact: true }).fill('2020')
  await page.getByLabel('许可协议名称', { exact: true }).fill('CC BY 4.0')
  await page.getByLabel('许可协议地址', { exact: true }).fill('https://example.org/terms')
  await page.getByLabel('隐私政策地址', { exact: true }).fill('/blog/pages/privacy')
  await button('社交平台').click()
  await page.getByLabel('社交平台名称1').fill('GitHub')
  await page.getByLabel('社交平台地址1').fill('https://example.org/github')
  await page.getByLabel('ICP 备案号', { exact: true }).fill('测试备案号')
  await button('博客 · 文章与评论').click()
  await page.getByRole('combobox', { name: '每页文章数' }).click()
  await page.getByRole('option', { name: '6', exact: true }).click()
  await page.getByRole('switch', { name: '允许提交评论' }).click()
  await save()
  await changed(() => comments(blog) === false && comments(replica) === false)
  assert.equal((await resolveHome(micro)).site.name, '个人网站')
  assert.equal(blog.ctx.businessConfigs.read(records[1].definition).pageSize, '6')
  const blockedComment = await request('/-/blog/comments?slug=example', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify({ content: '应该拒绝' }),
  })
  assert.equal(blockedComment.status, 403)
  await button('站点 · 网站信息').click()
  assert.equal(await input.inputValue(), '订阅站点')
  await save()
  const stale = {
    namespace: 'home',
    key: 'site',
    definitionRevision: site.definitionRevision,
    revision: 0,
    values: records[2].values,
  }
  assert.equal((await write(stale)).status, 409)
  for (let n = 0; n < 50 && (await resolveHome(micro)).site.name !== '订阅站点'; n++) await wait(40)
  for (const path of ['/', '/blog/home', '/user-center/profile', '/control/overview']) {
    for (const accept of ['text/html', 'application/vnd.ainess.rsc-navigation.v1']) {
      const response = await request(path, { headers: { ...headers, accept } })
      assert.equal(response.status, 200, path)
      assert.ok(response.headers.get('content-type')?.startsWith(accept), path)
      const text = await response.text()
      assert.ok(text.includes('订阅站点'), path)
      if (path !== '/user-center/profile') assert.ok(text.includes('测试备案号'), path)
      if (path === '/') assert.ok(text.includes('https://site.example.org'), path)
    }
  }
  const userConfig = { namespace: 'user-center', key: 'users', definitionRevision: 1, revision: 0 }
  assert.equal((await write({ ...userConfig, values: { ...records[3].values, pageSize: 11 } })).status, 400)
  assert.equal((await write({ ...userConfig, values: { ...records[3].values, pageSize: 12 } })).status, 200)
  await changed(() => users.ctx.businessConfigs.read(records[3].definition).pageSize === 12)
  await replica.stop()
  const replacement = await createBlogApp(registry.address).start()
  cleanup.defer(() => replacement.stop())
  await changed(() => comments(replacement) === false)
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await input.inputValue(), '订阅站点')
  await page.setViewportSize({ width: 390, height: 840 })
  assert.notEqual(await top(input), await top(title))
  await button('选择配置').click()
  const search = page.getByRole('textbox', { name: '搜索设置' })
  await search.fill('友链排序')
  await search.press('Enter')
  await page.getByRole('combobox', { name: '友链排序' }).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(await preference(), 'true')
  await page.setViewportSize({ width: 1357, height: 1050 })
  await panel.waitFor()
  assert.equal(await panel.getAttribute('data-state'), 'expanded')
  const createBlogRecord = (path: string, values: unknown) =>
    request(`/-/blog/manage/${path}`, {
      method: 'POST',
      headers: { cookie, origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify(values),
    })
  for (const [sortOrder, name] of ['Bravo', 'Alpha'].entries()) {
    const friend = await createBlogRecord('friend-links/create', {
      name,
      url: `https://${name.toLowerCase()}.example.org`,
      description: null,
      logoUrl: null,
      enabled: true,
      sortOrder,
    })
    assert.equal(friend.status, 201)
  }
  const friends = await browser.newPage()
  await friends.goto(`${origin}/blog/friends`)
  const names = friends.locator('main section a h3')
  assert.deepEqual(await names.allTextContents(), ['Bravo', 'Alpha'])
  const logos = friends.locator('main section a [data-slot=avatar]')
  assert.equal(await logos.count(), 2)
  const links = {
    namespace: 'blog',
    key: 'friendLinks',
    definitionRevision: records[0].definition.definitionRevision,
    revision: records[0].revision,
    values: { order: '网站名称', sections: true, icon: false },
  }
  assert.equal((await write(links)).status, 200)
  await changed(() =>
    [blog, replacement].every(service => service.ctx.businessConfigs.read(records[0].definition).sections),
  )
  await friends.reload()
  assert.deepEqual(await names.allTextContents(), ['Alpha', 'Bravo'])
  assert.deepEqual(await friends.locator('main section:has(h3) > h2').allTextContents(), ['A', 'B'])
  assert.equal(await logos.count(), 0)
  await friends.close()
  const category = await createBlogRecord('categories/create', {
    name: '开发',
    slug: 'dev',
    sortOrder: 0,
    description: null,
  })
  assert.equal(category.status, 201)
  const article = {
    title: '给个人网站换了一套骨架',
    slug: 'site-rebuild',
    summary: '文章的独立摘要',
    categoryId: (await category.json()).id,
    tagIds: [],
  }
  const markdown = new FormData()
  markdown.set('fields', JSON.stringify(article))
  markdown.set('content', new Blob(['记录这次改造。'], { type: 'text/markdown' }), 'content.md')
  const draft = await request('/-/blog/manage/posts/create', {
    method: 'POST',
    headers: { cookie, origin, 'sec-fetch-site': 'same-origin' },
    body: markdown,
  })
  assert.equal(draft.status, 201)
  assert.equal((await createBlogRecord('posts/publish', { id: (await draft.json()).id })).status, 200)
  const postHtml = await (await request('/blog/posts/site-rebuild?source=visitor')).text()
  assert.ok(postHtml.includes('content="文章的独立摘要"'))
  assert.doesNotMatch(postHtml, /og:image|twitter:image|summary_large_image/u)
  assert.match(postHtml, /评论已关闭/u)
  assert.ok(postHtml.includes('href="https://site.example.org/blog/posts/site-rebuild"'))
  assert.ok(!postHtml.includes('content="https://site.example.org/blog/posts/site-rebuild?source=visitor"'))
  assert.ok(!postHtml.includes('content="分享站点信息"'))
  const login = await request('/user-center/login')
  assert.match(await login.text(), /<title>[^<]+ · 订阅站点<\/title>/u)
  const overview = `${origin}/control/overview`
  await page.goto(overview, { waitUntil: 'networkidle' })
  await button('订阅站点').waitFor()
  const add = button('添加内容')
  await add.click()
  await button('标题').click()
  await page.getByLabel('标题文本').fill('最近在做')
  await button('完成编辑').click()
  const written = button('编辑标题')
  assert.equal(await written.locator('[data-slot=site-intro-title]').count(), 1)
  await add.click()
  await button('段落').click()
  await page.getByLabel('段落文本').fill('一段手写的独立内容。')
  await button('完成编辑').click()
  await add.click()
  await button('最新日志').click()
  await page.getByRole('link', { name: article.title }).waitFor()
  await add.click()
  await button('站点介绍').click()
  await button('站点介绍操作').click()
  assert.equal(await page.getByRole('menuitem', { name: '转为分栏' }).count(), 0)
  await page.getByRole('menuitem', { name: '下移' }).click()
  assert.equal(await intro.locator('[data-slot=site-intro]').count(), 0)
  await button('站点介绍操作').click()
  await page.getByRole('menuitem', { name: '上移' }).click()
  await intro.locator('[data-slot=site-intro]').waitFor()
  const contact = page.locator('a[href="mailto:contact@example.org"]')
  const heading = (name: string) => page.getByRole('heading', { name })
  await heading('从设置读取的标语。').waitFor()
  assert.equal(await contact.count(), 1)
  await add.click()
  assert.ok(await button('站点介绍').isDisabled())
  await button('收起').click()
  const introLink = intro.getByRole('link', { name: '站点介绍' })
  const [settings] = await Promise.all([page.waitForEvent('popup'), introLink.click()])
  await settings.waitForURL(origin + url, { waitUntil: 'networkidle' })
  assert.equal(await settings.getByLabel('网站名称', { exact: true }).inputValue(), '订阅站点')
  await settings.getByLabel('网站标语', { exact: true }).fill('更新后的站点介绍。')
  const updated = settings.waitForResponse(origin + action)
  await settings.getByRole('button', { name: '保存更改' }).click()
  assert.equal((await updated).status(), 200)
  await heading('更新后的站点介绍。').waitFor()
  await settings.close()
  assert.equal(page.url(), overview)
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.equal((await getHomeLayout(micro)).blocks.length, 0)
  await button('预览').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: '更新后的站点介绍。' }).waitFor()
  assert.equal(await dialog.locator('a[href="mailto:contact@example.org"]').count(), 1)
  const spacing = (el: Element) => {
    const style = getComputedStyle(el)
    return [style.paddingTop, style.rowGap]
  }
  const previewSpacing = await dialog.locator('[aria-label="正文区块"]').evaluate(spacing)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await button('保存更改').click()
  await page.getByText('已保存', { exact: true }).waitFor()
  assert.deepEqual((await getHomeLayout(micro)).blocks, [
    { kind: 'site-intro' },
    { kind: 'heading', text: '最近在做' },
    { kind: 'paragraph', text: '一段手写的独立内容。' },
    { kind: 'rsc', namespace: 'blog', id: 'latest-posts' },
  ])
  const published = await request('/')
  const publishedHtml = await published.text()
  assert.match(publishedHtml, /<h2[^>]*>更新后的站点介绍/u)
  assert.ok(publishedHtml.includes('这是一段可公开的介绍。'))
  assert.equal((publishedHtml.match(/href="mailto:contact@example.org"/gu) ?? []).length, 1)
  assert.ok(publishedHtml.includes('2020.11.30'))
  assert.ok(publishedHtml.includes('content="分享站点信息"'))
  assert.equal((publishedHtml.match(/href="https:\/\/example.org\/github"/gu) ?? []).length, 1)
  assert.ok(publishedHtml.includes('给个人网站换了一套骨架'))
  const center = async (el: typeof contact) =>
    el.evaluate(node => {
      const { top, height } = node.getBoundingClientRect()
      return top + height / 2
    })
  for (const name of ['拖动站点介绍', '站点介绍操作'])
    assert.ok(Math.abs((await center(button(name))) - (await center(introLink))) < 1)
  const publicPage = await browser.newPage()
  await publicPage.goto(origin, { waitUntil: 'networkidle' })
  assert.deepEqual(await publicPage.locator('main h2').allTextContents(), [
    '更新后的站点介绍。',
    '最近在做',
    '最新日志',
  ])
  assert.deepEqual(await publicPage.locator('main').evaluate(spacing), previewSpacing)
  await publicPage.setViewportSize({ width: 375, height: 844 })
  assert.deepEqual(await publicPage.locator('main').evaluate(spacing), ['32px', '32px'])
  assert.ok(await publicPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await publicPage.close()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const brand = page.getByRole('region', { name: '首页画布' }).locator('header')
  assert.equal((await brand.boundingBox())?.x, (await intro.boundingBox())?.x)
  await button('站点介绍操作').click()
  const target = page.getByRole('menuitem', { name: '前往站点设置' })
  assert.equal(await target.getAttribute('href'), url)
  assert.equal(await target.getAttribute('target'), '_blank')
  await page.getByRole('menuitem', { name: '移除', exact: true }).click()
  await intro.waitFor({ state: 'detached' })
  assert.equal(await contact.count(), 1)
  assert.equal(await page.locator('footer a[href="mailto:contact@example.org"]').count(), 1)
  assert.deepEqual(errors, [])
  await db.query('UPDATE users SET level=1 WHERE id=$1', [userId])
  const denied = await request(url, { headers })
  assert.equal(denied.status, 403)
  assert.match(await denied.text(), /data-site-layout="control"/u)
  assert.equal((await write(stale)).status, 403)
  await db.query('UPDATE users SET level=0 WHERE id=$1', [userId])
  assert.equal((await request(url, { headers })).status, 403)
  assert.equal((await write(stale)).status, 403)
})
