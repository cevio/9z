import assert from 'node:assert/strict'
import { randomUUID, randomBytes, scryptSync } from 'node:crypto'
import test from 'node:test'
import { createAdminApp } from '@9z/admin-server'
import { listAdminNavigation } from '@9z/admin-shared'
import { createAuthCenterApp } from '@9z/auth-center-server'
import {
  authCenter,
  decodeAuthorizationResult,
  encodeAuthorizationCommand,
  webAuthorizationMethod,
} from '@9z/auth-center-shared'
import { AuthorizationScene } from '@9z/auth-center-shared/scene'
import { createHomeApp } from '@9z/home-server'
import { getHomeLayout, homeContributions, listFrontNavigation, resolveHome } from '@9z/home-shared'
import { describeMethod, pullMethod } from '@9z/rsc-shared/artifacts'
import { createUserCenterApp } from '@9z/user-center-server'
import { createMicroRscRenderer } from '@ainess/rsc/micro'
import { chromium } from 'playwright-core'
import { databaseUrl, startBlog } from './support/application.ts'
import { checkOAuth } from './support/oauth.ts'
import { startTestGateway } from '@9z/gateway-server/testing'

test('Gateway serves the built Lines pages, attributed interactions and Blog admin pages', {
  skip: !databaseUrl,
  timeout: 100000,
}, async t => {
  const { app, db, registry, directory, cleanup, start } = await startBlog(t)
  const { micro } = app.ctx
  const home = await createHomeApp(registry.address).start()
  cleanup.defer(() => home.stop())
  const admin = await createAdminApp(registry.address).start()
  cleanup.defer(() => admin.stop())
  const auth = await createAuthCenterApp(registry.address).start()
  cleanup.defer(() => auth.stop())
  const users = await createUserCenterApp(registry.address).start()
  cleanup.defer(() => users.stop())
  const origin = await startTestGateway(registry.address, cleanup, directory)
  const request = (path: string, init: RequestInit = {}) => fetch(origin + path, { redirect: 'manual', ...init })
  const challenge = await request('/mcp', { method: 'POST' })
  assert.equal(challenge.status, 401)
  assert.ok(challenge.headers.get('www-authenticate')?.includes(`${origin}/.well-known/oauth-protected-resource/mcp`))
  for (const method of ['route', 'provider']) {
    assert.equal((await request(`/-/blog/mcp/${method}`, { method: 'POST' })).status, 404)
  }
  assert.equal((await request('/-/auth-center/mcp/oauth', { method: 'POST' })).status, 404)
  for (const [namespace, service] of [
    ['control', admin],
    ['auth-center', auth],
    ['user-center', users],
    ['blog', app],
  ] as const) {
    for (const operation of [describeMethod, pullMethod]) {
      assert.ok(
        service.ctx.microControllers.some(method => method.name === operation),
        `${namespace}: ${operation}`,
      )
      const path = `/-/${namespace}/${operation.replaceAll('.', '/')}`
      assert.equal((await request(path, { method: 'POST' })).status, 404, path)
    }
  }
  const resources = [
    ['posts', '文章'],
    ['pages', '单页'],
    ['categories', '分类'],
    ['comments', '评论'],
    ['friend-links', '友链'],
  ]
  await t.test('Blog publishes five destinations in order with short names', async () => {
    const navigation = (await listAdminNavigation(micro)).find(row => row.namespace === 'blog')
    const group = navigation?.entries[0]
    assert.ok(group && 'children' in group)
    assert.equal(group.title, '博客')
    assert.equal(group.icon, 'notebook-pen')
    assert.deepEqual(
      group.children.map(({ path, title }) => [path, title]),
      resources.map(([name, title]) => [`manage/${name}`, title]),
    )
  })
  assert.ok((await resolveHome(micro)).links.some(link => link.href === '/blog/home' && link.title === '博客'))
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
  const password = randomUUID()
  const salt = randomBytes(16)
  const passwordHash = [
    'scrypt',
    salt.toString('hex'),
    scryptSync(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }).toString('hex'),
  ].join('$')
  await db.query('UPDATE users SET password_hash=$1 WHERE id=$2', [passwordHash, userId])
  const cookie = await session(userId)
  const headers = { cookie }
  const { accessVerifier } = await import('@9z/auth-center-shared/access')
  assert.equal(
    await accessVerifier(micro)({ token: 'invalid', resource: `${origin}/mcp` }, AbortSignal.timeout(5000)),
    null,
  )
  for (const [method, path] of [
    ['PUT', '/-/control/overview'],
    ['DELETE', '/-/auth-center/logout'],
    ['POST', '/-/blog/manage/posts/delete'],
    ['GET', `/-/user-center/users/scopes?userId=${userId}`],
  ]) {
    const result = await request(path, { method, headers: { cookie, authorization: 'Bearer invalid' } })
    assert.equal(result.status, 401, path)
  }
  const json = (path: string, fields: unknown) =>
    request(`/-/blog/manage/${path}`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(fields),
    })
  const write = (path: string, fields: object, content: string) => {
    const body = new FormData()
    body.set('fields', JSON.stringify(fields))
    body.set('content', new Blob([content], { type: 'text/markdown' }), 'content.md')
    return request(`/-/blog/manage/${path}`, { method: 'POST', headers, body })
  }
  assert.equal((await request('/control/blog/manage/posts')).status, 302)
  assert.equal((await request('/control/blog/manage/posts?status=hidden', { headers })).status, 400)
  assert.equal((await request('/control/blog/manage/comments?order=unknown', { headers })).status, 400)
  assert.equal((await request('/blog/manage/posts', { headers })).status, 404)
  assert.equal((await request('/control/blog/manage/posts/extra', { headers })).status, 404)
  assert.equal((await request('/-/blog/manage/posts/publish', { method: 'POST' })).status, 401)
  const result = await json('categories/create', { name: '开发', slug: 'dev', description: null, sortOrder: 0 })
  assert.equal(result.status, 201)
  const categoryId = (await result.json()).id
  await t.test('public shell uses the site header, keeps the shared footer and drops the theme control', async () => {
    const html = (await (await request('/blog/home')).text()).replace(/<script\b[^>]*>.*?<\/script>/gsu, '')
    assert.match(html, /id="home-navigation"/u)
    assert.match(html, /aria-label="博客导航"/u)
    assert.match(html, /返回顶部/u)
    assert.doesNotMatch(html, /切换主题|更多文章|全部归档|返回博客首页|<footer[^>]*>.*?<nav/su)
  })
  const fields = { categoryId, title: '测试文章标题', slug: 'list', summary: '摘要', tagIds: [] }
  const body = `## 示例\n\n内容\n\n## 示例\n\n<script>alert(1)</script>\n\n${'文'.repeat(27000)}`
  const created = await write('posts/create', fields, body)
  assert.equal(created.status, 201)
  const { id } = await created.json()
  await t.test('paging keeps question marks inside an article search and subsequent filters', async () => {
    const path = '/control/blog/manage/posts?mode=search&q=has?mark&status=published&page=2&limit=10'
    const result = await request(path, { headers })
    assert.equal(result.status, 302)
    const location = new URL(result.headers.get('location') ?? '', origin)
    const expected = new URL(path, origin)
    expected.searchParams.set('page', '1')
    assert.equal(location.href, expected.href)
  })
  await t.test('the post picker is admin only and never returns the draft body', async () => {
    assert.equal((await request('/-/blog/manage/posts/options', { method: 'POST' })).status, 401)
    assert.equal((await json('posts/options', { page: 0 })).status, 400)
    const options = await json('posts/options', { query: '测试' })
    assert.equal(options.status, 200)
    assert.deepEqual(await options.json(), {
      items: [{ id, title: fields.title, slug: fields.slug, status: 'draft' }],
      page: 1,
      pageSize: 20,
      total: 1,
    })
  })
  const caller = {
    userId,
    clientId: 'fixture',
    resource: `${origin}/mcp`,
    grantId: 'fixture',
    authTime: 1,
    scopes: ['blog:posts:read'],
  }
  const mcpRead = { kind: 'tool' as const, name: 'blog_posts_read', caller, input: { id } }
  assert.ok(await app.ctx.mcpControllers.invoke(mcpRead))
  const { callProvider } = await import('@9z/mcp-shared/protocol')
  assert.ok(await callProvider(micro, 'blog', mcpRead, new AbortController().signal))
  const missing = await request('/blog/posts/list')
  assert.equal(missing.status, 404)
  const missingBody = await missing.text()
  assert.doesNotMatch(missingBody, /测试文章标题/u)
  assert.match(missingBody, /noindex/u)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  cleanup.defer(() => browser.close())
  await t.test('MCP OAuth binds a client, checks selections and replaces old grants', () =>
    checkOAuth(browser, origin, cookie, userId, id, password, categoryId),
  )
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(5000)
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))
  await t.test(
    'homepage account follows Web login, profile and confirmed logout without changing published links',
    async t => {
      const visitor = await browser.newPage({ viewport: { width: 1280, height: 840 } })
      t.after(() => visitor.close())
      visitor.setDefaultTimeout(6000)
      visitor.on('pageerror', error => errors.push(error.message))
      const links = () =>
        visitor.locator('#home-navigation a').evaluateAll(items => items.map(item => item.getAttribute('href')))
      const login = visitor.getByRole('link', { name: '登录', exact: true })
      const account = visitor.getByRole('button', { name: '账户菜单' })
      await visitor.goto(origin, { waitUntil: 'networkidle' })
      const published = ['/', ...(await resolveHome(micro)).links.map(link => link.href)]
      assert.deepEqual(await links(), published)
      await login.click()
      await visitor.locator('#login-email').fill('reader@example.org')
      await visitor.locator('#login-password').fill(password)
      await visitor.getByRole('button', { name: '登录', exact: true }).click()
      await visitor.getByRole('link', { name: '继续', exact: true }).click()
      await account.waitFor()
      assert.match((await account.textContent()) ?? '', /作者/u)
      assert.deepEqual(await links(), published)
      await account.click()
      await visitor.getByRole('menuitem', { name: '修改个人信息' }).click()
      await visitor.getByRole('heading', { name: '个人信息', exact: true }).waitFor()
      assert.deepEqual(await links(), published)
      assert.equal(await visitor.locator('#home-navigation [aria-current="page"]').count(), 0)
      await account.click()
      await visitor.getByRole('menuitem', { name: '退出登录' }).click()
      await visitor.getByRole('alertdialog').waitFor()
      await visitor.getByRole('button', { name: '取消', exact: true }).click()
      await visitor.goBack()
      await visitor.setViewportSize({ width: 375, height: 812 })
      let requests = 0
      visitor.on('request', request => {
        if (request.method() === 'DELETE') requests++
      })
      const openConfirmation = async () => {
        await account.click()
        await visitor.getByRole('menuitem', { name: '退出登录' }).click()
        await visitor.getByRole('alertdialog').waitFor()
      }
      await openConfirmation()
      await visitor.getByRole('button', { name: '取消', exact: true }).click()
      await openConfirmation()
      assert.equal(requests, 0)
      await visitor.route('**/-/auth-center/logout?*', route => route.fulfill({ status: 503 }), { times: 1 })
      const confirm = visitor.getByRole('button', { name: '确认退出', exact: true })
      await confirm.click()
      await visitor
        .getByRole('alert')
        .getByText(/退出登录失败/u)
        .waitFor()
      await confirm.click()
      await login.waitFor()
      assert.equal(requests, 2)
      assert.equal(visitor.url(), `${origin}/`)
      assert.deepEqual(await links(), published)
      assert.deepEqual(errors, [])
    },
  )
  const select = async (label: string, option: string, scope = page.locator('body')) => {
    const trigger = scope.getByRole('combobox', { name: label, exact: true })
    assert.equal(await trigger.getAttribute('data-slot'), 'select-trigger')
    await trigger.click()
    await page.getByRole('option', { name: option, exact: true }).click()
    await page.getByRole('listbox').waitFor({ state: 'hidden' })
  }
  await t.test('Blog offers an optional Home block and keeps page renderers private', async () => {
    const [block] = homeContributions(await listFrontNavigation(micro)).filter(item => item.namespace === 'blog')
    assert.equal(block?.title, '最新日志')
    assert.equal(block.rsc.moduleId, 'blog')
    assert.equal(block.rsc.entryId, 'latest-posts')
    assert.equal((await request('/-/blog/rsc/render')).status, 404)
    assert.equal((await request('/-/blog/navigation/home/preview')).status, 404)
    const { getHomePreview } = await import('@9z/home-shared')
    await assert.rejects(micro.request('blog', 'navigation.home.preview', new Uint8Array()), {
      code: 'INVALID_ARGUMENT',
    })
    assert.deepEqual((await getHomePreview(micro, block)).items, [])
    await assert.rejects(getHomePreview(micro, { ...block, id: 'unknown' }), { code: 'NOT_FOUND' })
    await assert.rejects(getHomePreview(micro, { ...block, rsc: { ...block.rsc, buildId: 'obsolete' } }), {
      code: 'NOT_FOUND',
    })
    const renderer = createMicroRscRenderer(micro, { service: 'blog' })
    for (const change of [{ entryId: 'manage' }, { entryId: 'lines' }, { buildId: 'obsolete' }]) {
      const target = { ...block.rsc, ...change }
      const stream = await renderer.render({ target, context: null, input: null })
      await assert.rejects(stream.flight[Symbol.asyncIterator]().next(), { code: 'NOT_FOUND' })
      await stream.close()
    }
    const forged = await renderer.render({ target: block.rsc, context: null, input: { status: 'draft' } })
    await assert.rejects(forged.flight[Symbol.asyncIterator]().next(), { code: 'INVALID_ARGUMENT' })
    await forged.close()
    const layout = await getHomeLayout(micro)
    assert.deepEqual(layout.blocks, [])
    assert.doesNotMatch(await (await request('/')).text(), /最新日志/u)
    await page.setExtraHTTPHeaders(headers)
    await page.goto(`${origin}/control/overview`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: '添加内容' }).click()
    await page.getByRole('button', { name: '最新日志', exact: true }).click()
    await page.getByText('暂无日志。', { exact: true }).waitFor()
    assert.equal(await page.getByText('测试文章标题').count(), 0)
    const saved = page.waitForResponse(`${origin}/-/control/overview`)
    await page.getByRole('button', { name: '保存更改' }).click()
    assert.equal((await saved).status(), 200)
    assert.deepEqual((await getHomeLayout(micro)).blocks, [{ kind: 'rsc', namespace: block.namespace, id: block.id }])
    const empty = await (await request('/')).text()
    assert.match(empty, /暂无日志/u)
    assert.doesNotMatch(empty, /测试文章标题|最新发布|阅读全文/u)
  })
  await page.setExtraHTTPHeaders({})
  assert.equal((await json('posts/publish', { id })).status, 200)
  await page.setExtraHTTPHeaders(headers)
  await page.goto(`${origin}/control/overview`, { waitUntil: 'networkidle' })
  const blogMenu = page.getByRole('button', { name: '博客', exact: true })
  assert.equal(await blogMenu.locator('svg.lucide-notebook-pen').count(), 1)
  const latestLink = page.getByRole('link', { name: '测试文章标题', exact: true })
  await latestLink.waitFor()
  assert.equal(await latestLink.getAttribute('href'), '/blog/posts/list')
  assert.equal(await latestLink.getAttribute('target'), '_blank')
  assert.equal(await latestLink.getByText('最新发布').count(), 1)
  assert.equal(await latestLink.getByText(fields.summary, { exact: true }).count(), 1)
  assert.ok(await latestLink.evaluate(link => link.clientWidth === link.closest('ol')?.clientWidth))
  await page.getByRole('button', { name: '预览', exact: true }).click()
  const previewLink = page.getByRole('dialog').getByRole('link', { name: '测试文章标题', exact: true })
  await previewLink.getByText('阅读全文').waitFor()
  assert.equal(await previewLink.getAttribute('target'), '_blank')
  assert.equal(await previewLink.getByText(fields.summary, { exact: true }).count(), 1)
  await page.keyboard.press('Escape')
  await page.setExtraHTTPHeaders({})
  for (const path of ['/blog/home', '/blog/categories/dev', '/blog/archives', '/blog/friends', '/blog/posts/list']) {
    const response = await request(path)
    assert.equal(response.status, 200, path)
    const html = await response.text()
    assert.match(html, /\/blog\/home/u)
    if (path === '/blog/posts/list') {
      assert.match(html, /lines-heading-示例-1/u)
      assert.match(html, /BlogPosting/u)
      assert.ok(!html.includes('<script>alert(1)</script>'))
    }
  }
  for (const path of [
    '/blog/posts/list/x',
    '/blog/posts/%6cist',
    '/blog/categories/missing',
    '/blog/archives?page=2',
    '/blog/posts/list/',
    '/blog/tags/nope',
  ])
    assert.equal((await request(path)).status, 404, path)
  await t.test('Blog page titles match the menu and tags have no standalone page', async () => {
    assert.equal((await request('/control/blog/manage/tags', { headers })).status, 404)
    for (const [name, title] of resources) {
      const path = `/control/blog/manage/${name}`
      const page = await request(path, { headers })
      assert.equal(page.status, 200, path)
      const html = await page.text()
      assert.ok(html.includes(`<title>${title} · 博客</title>`), path)
      assert.doesNotMatch(html, /标签管理|博客管理/u)
    }
  })
  assert.equal((await request('/blog/posts/list', { method: 'HEAD', headers })).status, 200)
  assert.equal((await db.query('SELECT view_count FROM blog_posts WHERE id=$1', [id])).rows[0].view_count, 0)
  const like = '/-/blog/likes?slug=list'
  assert.equal((await request(like, { method: 'PUT' })).status, 401)
  assert.equal(
    (await request(like, { method: 'PUT', headers: { ...headers, 'sec-fetch-site': 'cross-site' } })).status,
    403,
  )
  assert.equal((await request(like, { method: 'PUT', headers })).status, 200)
  assert.equal((await request('/-/blog/search?q=测试&q=xx')).status, 400)
  const comment = await request('/-/blog/comments?slug=list', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json', 'x-forwarded-for': '192.0.2.1' },
    body: JSON.stringify({ content: '本人评论' }),
  })
  assert.equal(comment.status, 201)
  assert.ok(!JSON.stringify(await comment.json()).includes('userAgent'))
  assert.equal((await db.query('SELECT ip_address FROM blog_comments')).rows[0].ip_address, null)
  await page.goto(`${origin}/blog/home`)
  await page.waitForLoadState('networkidle')
  assert.deepEqual(errors, [])
  assert.equal(await page.getByRole('navigation', { name: '博客导航' }).isVisible(), true)
  assert.equal(await page.getByRole('heading', { name: '最新文章' }).isVisible(), true)
  assert.equal(await page.getByRole('button', { name: '展开导航' }).isVisible(), false)
  await page.keyboard.press('Control+k')
  const search = page.getByRole('searchbox')
  await search.fill('测试')
  await page
    .getByRole('dialog')
    .getByRole('link', { name: /测试文章标题/u })
    .click()
  await page.waitForURL('**/blog/posts/list')
  await page.setViewportSize({ width: 375, height: 780 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.goBack()
  await page.waitForURL('**/blog/home')
  assert.deepEqual(errors, [])
  await page.setViewportSize({ width: 1440, height: 950 })
  await page.setExtraHTTPHeaders(headers)
  await t.test('a new post can create and select its first tag without losing draft fields', async () => {
    await page.goto(`${origin}/control/blog/manage/posts`, { waitUntil: 'networkidle' })
    await page.getByRole('table').getByText('测试文章标题').waitFor()
    await page.getByRole('button', { name: '写文章' }).click()
    const editor = page.locator('#editor')
    const body = editor.getByRole('textbox', { name: '正文', exact: true })
    const settings = page.getByRole('dialog', { name: '文章设置' })
    await editor.getByLabel('标题', { exact: true }).fill('带标签的草稿')
    await body.click()
    await page.keyboard.type('/')
    await page.locator('.cm-tooltip-autocomplete').getByText('表格', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Backspace')
    await page.keyboard.insertText('保留正在编辑的正文')
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('ControlOrMeta+b')
    await editor.getByRole('button', { name: '预览', exact: true }).click()
    await editor.locator('strong').getByText('保留正在编辑的正文').waitFor()
    await editor.getByRole('button', { name: '退出预览' }).click()
    await body.focus()
    await page.keyboard.press('ControlOrMeta+z')
    const show = async () => {
      await editor.getByRole('button', { name: '文章设置' }).click()
      await settings.waitFor()
    }
    await show()
    await settings.getByLabel('Slug', { exact: true }).fill('tagged-draft')
    await select('分类', '开发', settings)
    await settings.getByRole('button', { name: '新建标签' }).click()
    const name = settings.getByLabel('标签名称', { exact: true })
    const slug = settings.getByLabel('标签 Slug', { exact: true })
    const add = settings.getByRole('button', { name: '添加标签' })
    await name.fill('随笔')
    await slug.fill('notes')
    await settings.getByRole('button', { name: '保存草稿' }).click()
    await settings.getByText('请先添加标签或清空标签输入框。').waitFor()
    assert.ok(await name.evaluate(field => field === document.activeElement))
    assert.equal(await slug.inputValue(), 'notes')
    await slug.press('Enter')
    const tag = settings.getByRole('button', { name: '移除标签 随笔' })
    await tag.waitFor()
    assert.equal(await name.inputValue(), '')
    await name.fill('重复的路径')
    await slug.fill('notes')
    await add.click()
    await settings.getByText('标签名称或 Slug 已存在。').waitFor()
    assert.equal(await name.inputValue(), '重复的路径')
    assert.ok(await tag.isVisible())
    await name.clear()
    await slug.clear()
    await settings.getByRole('button', { name: '保存草稿' }).click()
    await page.waitForURL('**/manage/posts?id=*', { waitUntil: 'networkidle' })
    await body.waitFor()
    assert.equal(await body.textContent(), '保留正在编辑的正文')
    await show()
    await tag.click()
    const update = page.waitForResponse(`${origin}/-/blog/manage/posts/update`)
    const reload = page.waitForEvent('load')
    await settings.getByRole('button', { name: '保存更改', exact: true }).click()
    assert.equal((await update).status(), 200)
    await reload
    await show()
    assert.ok(!(await tag.isVisible()))
    await settings.getByRole('button', { name: '返回正文' }).click()
    assert.deepEqual(errors, [])
  })
  await page.goto(`${origin}/control/blog/manage/posts?id=${id}`, { waitUntil: 'networkidle' })
  assert.deepEqual(errors, [])
  const toolbar = page.getByRole('group', { name: '正文工具栏' })
  const source = page.getByRole('textbox', { name: '正文', exact: true })
  await source.waitFor()
  assert.equal(await page.locator('textarea[aria-label="正文"]').count(), 0)
  assert.ok((await page.locator('.cm-content').first().getByText('示例', { exact: false }).count()) >= 1)
  const measure = await toolbar.evaluate(element => {
    const buttons = element.querySelectorAll('button')
    const row = element.getBoundingClientRect()
    return {
      width: row.width,
      delta:
        buttons[0].getBoundingClientRect().left +
        buttons[buttons.length - 1].getBoundingClientRect().right -
        row.left -
        row.right,
    }
  })
  assert.ok(measure.width <= 896 && Math.abs(measure.delta) < 1)
  await toolbar.getByRole('button', { name: '分屏' }).click()
  await page.locator('#preview').getByRole('heading', { name: '示例' }).first().waitFor()
  await toolbar.getByRole('button', { name: '分屏' }).click()
  await page.getByRole('button', { name: '检查文章' }).click()
  await page.getByText('检查通过，可以发布').waitFor()
  await page.goto(`${origin}/control/blog/manage/pages`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '新建单页' }).click()
  await page.getByLabel('标题', { exact: true }).fill('关于本站')
  await source.click()
  await page.keyboard.insertText('## 独立页面正文')
  await page.getByRole('button', { name: '单页设置' }).click()
  const settings = page.getByRole('dialog', { name: '单页设置' })
  await settings.getByLabel('Slug', { exact: true }).fill('about')
  await settings.getByLabel('摘要', { exact: true }).fill('独立页面摘要')
  await select('展示位置', '导航和侧栏', settings)
  await settings.getByRole('button', { name: '保存草稿' }).click()
  await page.waitForURL('**/manage/pages?id=*', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '单页设置' }).click()
  assert.equal(await page.locator('#position [data-slot=select-value]').textContent(), '导航和侧栏')
  await select('展示位置', '侧栏', settings)
  await settings.getByRole('button', { name: '返回正文' }).click()
  await settings.waitFor({ state: 'hidden' })
  assert.equal(await page.getByRole('button', { name: '发布', exact: true }).count(), 0)
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /更多操作/ }).click()
  await page.getByRole('menuitem', { name: '删除', exact: true }).click()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.getByRole('button', { name: '发布', exact: true }).click()
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: /更多操作/ }).click()
  await page.getByRole('menuitem', { name: '查看公开页面' }).click()
  await page.getByRole('heading', { name: '独立页面正文' }).waitFor()
  await page.goto(`${origin}/blog/posts/list`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '取消点赞' }).click()
  await page.getByRole('button', { name: '点赞', exact: true }).waitFor()
  await page.getByLabel('评论内容').fill('浏览器发表的评论')
  await page.getByRole('button', { name: '预览评论' }).click()
  await page.locator('#comments .lines-markdown').getByText('浏览器发表的评论').waitFor()
  await page.getByRole('button', { name: '编辑评论' }).click()
  await page.getByRole('button', { name: '发表评论' }).click()
  await page.getByText('浏览器发表的评论').waitFor()
  await select('评论排序', '最早在前')
  await page.getByText('本人评论').waitFor()
  const visible = await request('/-/blog/comments?slug=list')
  assert.deepEqual((await visible.json()).items, [])
  const pending = await request('/-/blog/comments?slug=list', { headers })
  assert.equal((await pending.json()).items.length, 2)
  await page.getByRole('button', { name: '账户菜单' }).click()
  await page.getByRole('menuitem', { name: '退出登录' }).click()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  assert.deepEqual(errors, [])
  await t.test('comment filtering uses titles and keeps ordering when selecting and clearing a post', async () => {
    const path = `${origin}/control/blog/manage/comments?order=asc&limit=1`
    await page.goto(path, { waitUntil: 'networkidle' })
    const rows = page.locator('tbody tr')
    assert.equal(await rows.count(), 1)
    const first = (await rows.first().textContent()) ?? ''
    const article = rows.first().getByRole('link', { name: fields.title, exact: true })
    for (const width of [1357, 320, 1024]) {
      await page.setViewportSize({ width, height: 900 })
      assert.equal(await article.count(), 1)
      assert.equal(await article.getAttribute('href'), '/blog/posts/list')
      assert.equal(await article.getAttribute('target'), '_blank')
    }
    assert.match(first, /作者/u)
    assert.ok(!first.includes(`用户 ${userId.slice(0, 6)}`))
    assert.ok(await rows.first().locator('[data-slot="avatar-fallback"] svg').isVisible())
    assert.ok(await page.getByRole('link', { name: '下一页' }).isVisible())
    await page.getByRole('link', { name: '第 2 页', exact: true }).click()
    await page.waitForURL(`${path}&page=2`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: '按文章筛选' }).click()
    const search = page.getByRole('searchbox', { name: '搜索文章标题' })
    await search.fill('没有这篇文章')
    await page.getByText('没有匹配的文章').waitFor()
    await search.fill('测试')
    await page.getByRole('button', { name: /测试文章标题.*\/list/u }).click()
    await page.waitForURL(`${path}&postId=${id}`, { waitUntil: 'networkidle' })
    assert.equal(await rows.count(), 1)
    await page.getByRole('button', { name: '清除文章筛选' }).click()
    await page.waitForURL(path, { waitUntil: 'networkidle' })
  })
  await t.test('the article picker can go back when the last page empties during a search', async t => {
    await db.query(
      `INSERT INTO blog_posts(category_id, title, slug, content, status)
       SELECT $1, '翻页测试' || i, 'picker-' || i, '正文', 'draft' FROM generate_series(1,21) AS i`,
      [categoryId],
    )
    t.after(async () => {
      await db.query("DELETE FROM blog_posts WHERE slug LIKE 'picker-%'")
    })
    await page.goto(`${origin}/control/blog/manage/comments`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: '按文章筛选' }).click()
    const picker = page.getByRole('dialog', { name: '选择文章' })
    await picker.getByRole('searchbox').fill('翻页测试')
    await picker.getByText('共 21 条').waitFor()
    await db.query("DELETE FROM blog_posts WHERE slug='picker-21'")
    await picker.getByRole('button', { name: '下一页' }).click()
    await picker.getByText('共 20 条').waitFor()
    await picker.getByRole('button', { name: '上一页' }).click()
    await picker.getByText('翻页测试1', { exact: true }).waitFor()
    assert.equal(await picker.getByRole('searchbox').inputValue(), '翻页测试')
  })
  await t.test('selects submit the chosen filters and clear empty values and stale errors', async () => {
    const path = `${origin}/control/blog/manage/posts`
    await page.goto(path, { waitUntil: 'networkidle' })
    await page.getByRole('tab', { name: '已发布' }).click()
    await page.waitForURL(`${path}?status=published`, { waitUntil: 'networkidle' })
    await select('文章分类', '开发')
    await page.waitForURL(`${path}?status=published&categoryId=${categoryId}`, { waitUntil: 'networkidle' })
    assert.equal(await page.getByRole('tab', { name: '已发布' }).getAttribute('aria-selected'), 'true')
    await page.getByRole('tab', { name: '全部' }).click()
    await page.waitForURL(`${path}?categoryId=${categoryId}`, { waitUntil: 'networkidle' })
    await select('文章分类', '全部分类')
    await page.waitForURL(path, { waitUntil: 'networkidle' })
    const search = page.getByRole('searchbox', { name: '搜索文章' })
    await search.fill('测试文章')
    await search.press('Enter')
    await page.waitForURL(/mode=search/u, { waitUntil: 'networkidle' })
    assert.equal(await search.inputValue(), '测试文章')
    await page.goto(`${origin}/blog/archives`, { waitUntil: 'networkidle' })
    const month = page.getByRole('combobox', { name: '月份', exact: true })
    await month.press('Enter')
    await page.getByRole('listbox').waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('listbox').waitFor({ state: 'hidden' })
    assert.ok(await month.evaluate(element => element === document.activeElement))
    await select('月份', '2 月')
    await page.getByRole('button', { name: '筛选', exact: true }).click()
    const error = page.getByText('选择月份时请同时填写年份。')
    await error.waitFor()
    await select('月份', '全年')
    assert.equal(await error.count(), 0)
    const row = page.getByRole('form', { name: '归档筛选' })
    for (const width of [1357, 1024, 390, 376, 320]) {
      await page.setViewportSize({ width, height: 840 })
      for (const name of ['按年月', '时间段']) {
        await row.getByRole('tab', { name }).click()
        const positions = await row.locator('[role=tablist], [role=combobox], [type=submit], a').evaluateAll(elements =>
          elements.map(element => {
            const { y, height } = element.getBoundingClientRect()
            return y + height / 2
          }),
        )
        assert.equal(positions.length, 5)
        assert.ok(Math.max(...positions) - Math.min(...positions) < 1, String(width))
        assert.ok(await row.evaluate(element => element.scrollWidth <= element.clientWidth))
      }
    }
    const year = new Date().getUTCFullYear()
    await select('起始月份', `${year} 年 12 月`)
    await row.getByRole('tab', { name: '按年月' }).click()
    await row.getByRole('tab', { name: '时间段' }).click()
    assert.match((await row.getByRole('combobox', { name: '起始月份' }).textContent()) ?? '', /12 月/u)
    await select('结束月份', `${year} 年 1 月`)
    await row.getByRole('button', { name: '筛选' }).click()
    await page.getByText('结束月份不能早于开始月份。').waitFor()
    await select('起始月份', `${year} 年 1 月`)
    await select('结束月份', `${year} 年 12 月`)
    await row.getByRole('button', { name: '筛选' }).click()
    await page.waitForURL(`**/blog/archives?startYear=${year}&startMonth=1&endYear=${year}&endMonth=12`)
    await page.getByRole('link', { name: '重置', exact: true }).click()
    await page.waitForURL('**/blog/archives')
    await page.setViewportSize({ width: 1440, height: 950 })
    assert.deepEqual(errors, [])
  })
  await t.test('management tables collapse on mobile and table layout does not edit the saved source', async () => {
    const managed = `${origin}/control/blog/manage/posts`
    const content = '开头\n\n|名称|内容|\n|---|---|\n|文章|博客|\n\n结尾'
    const draft = await write('posts/create', { ...fields, slug: 'table-draft', title: '排版测试' }, content)
    const { id } = await draft.json()
    await page.goto(managed, { waitUntil: 'networkidle' })
    const row = page.getByRole('row').filter({ hasText: '排版测试' })
    assert.equal(await row.getByText('草稿', { exact: true }).filter({ visible: true }).count(), 1)
    await page.setViewportSize({ width: 390, height: 844 })
    await row.getByRole('link', { name: '排版测试' }).waitFor()
    assert.equal(await row.getByRole('link', { name: /编辑/ }).count(), 0)
    assert.ok(await row.evaluate(tr => tr.querySelectorAll('td')[0].clientWidth > tr.clientWidth * 0.75))
    await row.getByRole('link', { name: '排版测试' }).click()
    await page.locator('.tbl-table-widget').waitFor()
    await page.getByRole('button', { name: '发布', exact: true }).waitFor()
    for (const width of [390, 768, 1037, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await page.waitForFunction(() => {
        const title = document.querySelector('input[aria-label=标题]')
        const line = document.querySelector('.cm-line')
        if (!title || !line) return false
        const left = (e: Element) => e.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(e).paddingLeft)
        return Math.abs(left(title) - left(line)) < 1 && document.documentElement.scrollWidth <= innerWidth
      })
    }
    await page.getByLabel('标题', { exact: true }).fill('只改标题')
    const updated = page.waitForResponse(`${origin}/-/blog/manage/posts/update`)
    await page.getByRole('button', { name: '保存更改', exact: true }).click()
    assert.equal((await updated).status(), 200)
    await page.waitForLoadState('networkidle')
    assert.equal((await db.query('SELECT content FROM blog_posts WHERE id=$1', [id])).rows[0].content, content)
    await page.locator('.tbl-cell').last().click()
    await page.locator('.tbl-cell-editor .cm-content:focus').waitFor()
    await page.keyboard.insertText('修改单元格')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '保存更改', exact: true }).waitFor()
    const tableEdit = page.waitForResponse(`${origin}/-/blog/manage/posts/update`)
    await page.keyboard.press('ControlOrMeta+s')
    assert.equal((await tableEdit).status(), 200)
    await page.waitForLoadState('networkidle')
    assert.match((await db.query('SELECT content FROM blog_posts WHERE id=$1', [id])).rows[0].content, /修改单元格/u)
    await page.goto(managed, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: '更多操作 · 只改标题' }).click()
    await page.getByRole('menuitem', { name: '删除' }).click()
    await page.getByRole('button', { name: '确认删除' }).click()
    await page.getByText('只改标题').waitFor({ state: 'hidden' })
    assert.equal((await db.query('SELECT id FROM blog_posts WHERE id=$1', [id])).rowCount, 0)
  })
  await t.test('catalog and comment dialogs submit existing management actions', async () => {
    const go = async (name: string) => {
      await page.goto(`${origin}/control/blog/manage/${name}`, { waitUntil: 'networkidle' })
    }
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    await go('categories')
    await button('新建分类').click()
    await dialog.getByLabel('分类名称').fill('界面验证')
    await dialog.getByLabel('Slug').fill('test-ui')
    await dialog.getByRole('button', { name: '新建分类' }).click()
    await page.waitForURL('**/manage/categories?id=*', { waitUntil: 'networkidle' })
    await dialog.getByLabel('分类名称').fill('修改分类')
    await button('保存更改').click()
    await dialog.getByRole('button', { name: '更多操作 · 修改分类' }).click()
    await page.getByRole('menuitem', { name: '删除' }).click()
    await button('确认删除').click()
    await page.waitForURL('**/manage/categories', { waitUntil: 'networkidle' })
    assert.equal((await db.query("SELECT id FROM blog_categories WHERE slug='test-ui'")).rowCount, 0)
    await go('friend-links')
    await button('添加友链').click()
    await dialog.getByLabel('站点名称').fill('示例页')
    await dialog.getByLabel('目标网址').fill('https://example.com/ui')
    await dialog.getByRole('button', { name: '添加友链' }).click()
    await page.waitForURL('**/manage/friend-links?id=*', { waitUntil: 'networkidle' })
    assert.ok(await page.getByRole('switch', { name: '启用友链' }).isChecked())
    await button('取消').click()
    await page.waitForURL('**/manage/friend-links', { waitUntil: 'networkidle' })
    await button('更多操作 · 示例页').click()
    await page.getByRole('menuitem', { name: '停用' }).click()
    await page.getByText('已停用', { exact: true }).filter({ visible: true }).waitFor()
    await button('更多操作 · 示例页').click()
    await page.getByRole('menuitem', { name: '删除' }).click()
    await button('确认删除').click()
    await page.getByText('暂无友链').waitFor()
    await go('comments')
    await page.getByRole('link', { name: '本人评论', exact: true }).click()
    assert.equal(await dialog.getAttribute('data-slot'), 'sheet-content')
    const article = dialog.getByRole('link', { name: fields.title, exact: true })
    assert.equal(await article.getAttribute('href'), '/blog/posts/list')
    assert.equal(await article.getAttribute('target'), '_blank')
    await button('提交详情').click()
    await dialog.getByText('User-Agent').waitFor()
    assert.ok(await dialog.getByText('作者', { exact: true }).isVisible())
    assert.ok(await dialog.locator('[data-slot="avatar-fallback"] svg').isVisible())
    const detail = (await dialog.textContent()) ?? ''
    assert.ok(!detail.includes(userId) && !detail.includes(id.slice(0, 8)))
    assert.doesNotMatch(detail, /文章 ID/u)
    await button('提交详情').click()
    await dialog.getByText('User-Agent').waitFor({ state: 'hidden' })
    await dialog.getByLabel('站长回复').fill('后台回复')
    await button('保存回复').click()
    await dialog.getByText(/回复于/u).waitFor()
    await button('通过').click()
    await dialog.getByText('已通过').waitFor()
    await button('清除回复').click()
    await dialog.getByText(/回复于/u).waitFor({ state: 'hidden' })
    assert.deepEqual(errors, [])
  })

  await t.test('management filters and public discovery follow publication, tags and friend visibility', async () => {
    const tag = await json('tags/create', { name: '测试标签', slug: 'tests' })
    assert.equal(tag.status, 201)
    const tagId = (await tag.json()).id
    const update = { id, ...fields, tagIds: [tagId] }
    assert.equal((await write('posts/update', update, body)).status, 200)
    const tagPage = await request('/blog/tags/tests')
    assert.equal(tagPage.status, 200)
    assert.match(await tagPage.text(), /测试文章标题/u)
    const friend = {
      name: '友站',
      url: 'https://example.org',
      description: null,
      logoUrl: null,
      enabled: true,
      sortOrder: 0,
    }
    const created = await json('friend-links/create', friend)
    assert.equal(created.status, 201)
    const friendKey = await created.json()
    assert.match(await (await request('/blog/friends')).text(), /友站/u)
    assert.equal((await json('friend-links/disable', friendKey)).status, 200)
    assert.doesNotMatch(await (await request('/blog/friends')).text(), /友站/u)
    assert.equal((await json('friend-links/enable', friendKey)).status, 200)
    assert.equal((await json('friend-links/delete', friendKey)).status, 200)
    const management = '/control/blog/manage/posts'
    for (const query of ['mode=search&q=测试&status=published', 'mode=archive', `categoryId=${categoryId}`]) {
      const list = await request(`${management}?${query}`, { headers })
      assert.equal(list.status, 200)
      assert.match(await list.text(), /测试文章标题/u)
    }
    const lost = await request(`${management}?status=published&cursor=${randomUUID()}`, { headers })
    assert.equal(lost.status, 400)
    const html = await lost.text()
    assert.match(html, /分页位置已失效/u)
    assert.match(html, /href="\/control\/blog\/manage\/posts\?status=published"/u)
  })
  await t.test('a million characters survive creation, audit, update, publication and both Flight pages', async () => {
    const prefix = '## 大文档\n\n原文 😀 \\ `code`\n\n'
    const suffix = '最后一行'
    const long = prefix + '文'.repeat(1_000_000 - Array.from(prefix).length - suffix.length) + suffix
    const article = { ...fields, slug: 'long-read', title: '长文传输测试' }
    const created = await write('posts/create', article, long)
    assert.equal(created.status, 201)
    const { id } = await created.json()
    const saved = await db.query('SELECT content FROM blog_posts WHERE id=$1', [id])
    assert.ok(saved.rows[0].content === long)
    const { categoryId, title, summary, tagIds } = article
    const checked = await write('posts/audit', { categoryId, title, summary, tagIds }, long)
    assert.equal(checked.status, 200)
    assert.equal((await checked.json()).publishable, true)
    const updated = long.replace(suffix, '修改结尾')
    assert.equal((await write('posts/update', { id, ...article }, updated)).status, 200)
    assert.equal((await write('posts/update', { id, ...article }, `${updated}!`)).status, 400)
    assert.equal((await json('posts/publish', { id })).status, 200)
    const detail = await request('/blog/posts/long-read')
    assert.equal(detail.status, 200)
    assert.ok((await detail.text()).includes('修改结尾'))
    await page.goto(`${origin}/control/blog/manage/posts?id=${id}`, { waitUntil: 'networkidle', timeout: 20000 })
    await source.waitFor()
    assert.equal(await page.getByText('1,000,000 / 1,000,000', { exact: true }).count(), 1)
    await toolbar.getByRole('button', { name: '预览' }).click()
    await page.getByRole('heading', { name: '大文档' }).waitFor({ timeout: 15000 })
    assert.ok((await page.locator('#preview').textContent())?.endsWith('修改结尾'))
    await toolbar.getByRole('button', { name: '退出预览' }).click()
    const pending = page.waitForResponse(`${origin}/-/blog/manage/posts/update`, { timeout: 15000 })
    await page.getByRole('button', { name: '保存更改' }).click()
    assert.equal((await pending).status(), 200)
    assert.ok((await db.query('SELECT content FROM blog_posts WHERE id=$1', [id])).rows[0].content === updated)
    assert.deepEqual(errors, [])
  })
  await t.test('approval, raw metadata isolation and multiple bounded comment pages', async () => {
    const [entry] = (await db.query('SELECT id FROM blog_comments ORDER BY created_at LIMIT 1')).rows
    assert.equal((await json('comments/reply', { id: entry.id, replyContent: '答复' })).status, 200)
    assert.equal((await json('comments/approve', entry)).status, 200)
    const approved = await request('/-/blog/comments?slug=list')
    const [comment] = (await approved.json()).items
    assert.equal(comment.user.displayName, '作者')
    assert.equal(comment.replyContent, '答复')
    assert.equal('ipAddress' in comment || 'userAgent' in comment, false)
    assert.equal((await json('comments/reject', entry)).status, 200)
    await db.query(
      `INSERT INTO blog_comments(post_id,user_id,content,status,ip_address,user_agent)
       SELECT $1,$2,repeat('评',2000),'approved','192.0.2.10','Private-Browser' FROM generate_series(1,25)`,
      [id, userId],
    )
    const ids = new Set<string>()
    let cursor: string | null = null
    do {
      const next: Response = await request(`/-/blog/comments?slug=list&limit=100${cursor ? `&cursor=${cursor}` : ''}`)
      assert.equal(next.status, 200)
      const data = await next.json()
      assert.ok(data.items.length && data.items.length < 25)
      for (const item of data.items) {
        assert.ok(!ids.has(item.id))
        ids.add(item.id)
      }
      cursor = data.nextCursor
    } while (cursor)
    assert.equal(ids.size, 25)
    const html = await (await request('/blog/posts/list')).text()
    assert.ok(!html.includes('192.0.2.10') && !html.includes('Private-Browser'))
  })
  await t.test('loading older comments keeps a new submission last in ascending order', async () => {
    await page.goto(`${origin}/blog/posts/list`, { waitUntil: 'networkidle' })
    await select('评论排序', '最早在前')
    const comments = page.locator('#comments article')
    const latest = '翻页前新发表的评论'
    await page.getByLabel('评论内容').fill(latest)
    await page.getByRole('button', { name: '发表评论' }).click()
    await page.getByText(latest).waitFor()
    const more = page.getByRole('button', { name: '加载更多' })
    do {
      await more.click()
      await page.locator('#comments button:disabled').filter({ hasText: '加载更多' }).waitFor({ state: 'hidden' })
      assert.equal(await comments.last().getByText(latest).count(), 1)
      assert.equal(await comments.getByText(latest).count(), 1)
    } while (await more.isVisible())
  })
  await t.test('comments use the site avatar fallback when the author has no picture', async () => {
    await page.goto(`${origin}/blog/posts/list`, { waitUntil: 'networkidle' })
    const header = page.locator('#comments article header').first()
    assert.equal(await header.locator('[data-slot="avatar-fallback"] svg').count(), 1)
  })
  await t.test('home, category and tag pagination keep the same public set and sidebar', async () => {
    const category = await json('categories/create', { name: '专题', slug: 'series', description: null, sortOrder: 10 })
    const series = (await category.json()).id
    await db.query("UPDATE blog_posts SET status='archived' WHERE slug='long-read'")
    await db.query(
      `INSERT INTO blog_posts(category_id, title, slug, content, status, published_at)
       SELECT $1, '专题文章' || i, 'series-' || i, '正文', 'published', '2025-02-01'::timestamptz + i * interval '1 day'
       FROM generate_series(1,10) AS i`,
      [series],
    )
    await db.query(
      `INSERT INTO blog_post_tags(post_id,tag_id)
       SELECT post.id, tag.id FROM blog_posts post CROSS JOIN blog_tags tag
       WHERE post.category_id=$1 AND tag.slug='tests' AND post.slug <> 'series-1'`,
      [series],
    )
    const search = await request('/control/blog/manage/posts?mode=search&q=专题文章&status=published&page=2&limit=6', {
      headers,
    })
    assert.equal(search.status, 200)
    const results = (await search.text()).replace(/<script\b[^>]*>.*?<\/script>/gsu, '')
    assert.match(results, /aria-label="共 10 条"/u)
    assert.equal(results.match(/<tbody\b.*?<\/tbody>/su)?.[0].match(/<tr\b/gu)?.length, 4)
    assert.match(results, /href="[^"]*mode=search[^"]*q=[^"]*status=published[^"]*page=1[^"]*limit=6"/u)
    const hidden = await write('posts/create', { ...fields, slug: 'hidden', title: '不可见草稿' }, '不公开')
    assert.equal(hidden.status, 201)
    for (const [path, count] of [
      ['home', 10],
      ['categories/series', 9],
      ['tags/tests', 9],
    ] as const) {
      await page.goto(`${origin}/blog/${path}`, { waitUntil: 'networkidle' })
      const rows = page.locator('main article :is(h1, h2) a')
      const titles = await rows.allTextContents()
      assert.equal(titles.length, count)
      assert.equal(new Set(titles).size, count)
      assert.equal(await page.getByText('不可见草稿').count(), 0)
      const latest = page.locator('aside').getByRole('link', { name: '测试文章标题', exact: true })
      assert.equal(await latest.count(), 1)
      await page.getByRole('link', { name: '下一页' }).click()
      await page.waitForURL(`**/blog/${path}?page=2`)
      await page.getByRole('link', { name: '上一页' }).waitFor()
      assert.equal(await rows.count(), 1)
      assert.ok(!titles.includes((await rows.allTextContents())[0]))
      assert.equal(await latest.count(), 1)
    }
    await page.emulateMedia({ colorScheme: 'dark' })
    for (const path of [
      'home',
      'posts/list',
      'categories/series',
      'tags/tests',
      'archives',
      'pages/about',
      'friends',
    ]) {
      await page.goto(`${origin}/blog/${path}`)
      assert.equal(
        await page.locator('footer nav, [aria-label="切换主题"], [aria-label="文章目录"], [data-lines].dark').count(),
        0,
      )
      assert.equal(await page.getByText('文章目录', { exact: true }).count(), 0)
      assert.deepEqual(
        await page.locator('main aside h2').allTextContents(),
        ['关于本站', '分类', '标签', '最新评论', '最新文章', '文章归档'],
        path,
      )
      assert.equal(await page.locator('#home-navigation [aria-current=page]').getAttribute('href'), '/blog/home')
      const current = page.getByRole('navigation', { name: '博客导航' }).locator('[aria-current=page]')
      assert.equal(await current.evaluate(el => getComputedStyle(el, '::after').height), '2px', path)
      assert.equal(await page.locator('main aside').getByText('不可见草稿').count(), 0)
    }
    await page.emulateMedia({ colorScheme: 'light' })
    await page.setViewportSize({ width: 375, height: 780 })
    await page.goto(`${origin}/blog/home`, { waitUntil: 'networkidle' })
    assert.equal(await page.locator('aside').isVisible(), false)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.getByRole('button', { name: '内容发现' }).click()
    await page.getByRole('heading', { name: '文章归档' }).waitFor()
    await page.getByRole('button', { name: '展开导航' }).click()
    await page.getByRole('menuitem', { name: '归档' }).click()
    await page.waitForURL('**/blog/archives')
    assert.deepEqual(errors, [])
  })
  await t.test('the homepage features the newest public post beside four links and stacks them on mobile', async () => {
    const summary = '这是一段跨多行的文章摘要。'.repeat(20)
    await db.query("UPDATE blog_posts SET summary=title || $1 WHERE id=$2 OR slug LIKE 'series-%'", [summary, id])
    await page.setExtraHTTPHeaders({})
    const response = await page.goto(origin, { waitUntil: 'networkidle' })
    assert.ok(response)
    const html = (await response.text()).replace(/<script\b[^>]*>.*?<\/script>/gsu, '')
    assert.match(html, /最新发布.*测试文章标题.*阅读全文/su)
    assert.ok(html.includes(`测试文章标题${summary}`) && html.includes(`专题文章10${summary}`))
    assert.doesNotMatch(html, /不可见草稿/u)
    const block = page.getByRole('region', { name: '最新日志' })
    const posts = block.getByRole('listitem')
    assert.equal(await block.locator('[data-slot=item-group]').count(), 1)
    assert.deepEqual(await posts.getByRole('link').evaluateAll(items => items.map(a => a.getAttribute('aria-label'))), [
      '测试文章标题',
      '专题文章10',
      '专题文章9',
      '专题文章8',
      '专题文章7',
    ])
    assert.equal(await posts.locator('time[datetime]').count(), 5)
    assert.match((await posts.first().locator('time').textContent()) ?? '', /^\d{4}\.\d{2}\.\d{2}$/u)
    assert.equal(await block.getByText('最新发布').count(), 1)
    assert.equal(await posts.first().getByRole('link').getByText('阅读全文').count(), 1)
    assert.equal(await posts.first().getByRole('link').getAttribute('target'), null)
    assert.equal(await block.getByRole('link', { name: '全部日志' }).getAttribute('href'), '/blog/home')
    const visibleLines = () =>
      posts.locator('[data-slot="item-description"]').evaluateAll(items =>
        items.map(item => {
          if (item.scrollHeight <= item.clientHeight) return 'unclipped'
          return item.clientHeight / Number.parseFloat(getComputedStyle(item).lineHeight)
        }),
      )
    await page.setViewportSize({ width: 1280, height: 900 })
    assert.deepEqual(await visibleLines(), [5, 1, 1, 1, 1])
    const [lead, ...others] = await posts.evaluateAll(rows => rows.map(row => row.getBoundingClientRect().toJSON()))
    assert.ok(lead.right < others[0].left)
    assert.equal(lead.top, others[0].top)
    assert.equal(lead.bottom, others.at(-1).bottom)
    await page.setViewportSize({ width: 375, height: 780 })
    assert.deepEqual(await visibleLines(), [5, 1, 1, 1, 1])
    const stacked = await posts.evaluateAll(rows => rows.map(row => row.getBoundingClientRect().toJSON()))
    assert.ok(stacked.every((row, i) => row.left === stacked[0].left && (!i || row.top >= stacked[i - 1].bottom)))
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await posts.last().getByRole('link').click()
    await page.waitForURL('**/blog/posts/series-7')
    await page.goBack()
    await block.waitFor()
    assert.deepEqual(errors, [])
  })
  await t.test('links and editor keep assigned taxonomy beyond the public directory limits', async () => {
    await db.query(`INSERT INTO blog_categories(name,slug,sort_order)
      SELECT 'first-' || i, 'first-' || i, -1 FROM generate_series(1,500) i`)
    await db.query(`INSERT INTO blog_tags(name,slug)
      SELECT 'first-' || i, 'first-' || i FROM generate_series(1,1000) i`)
    const tagId = (await db.query("SELECT id FROM blog_tags WHERE slug='tests'")).rows[0].id
    const { blogPublic } = app.ctx.models
    const call = { caller: null }
    assert.equal((await blogPublic.listCategories({}, call)).length, 500)
    assert.equal((await blogPublic.listTags({}, call)).length, 1000)
    const paths = ['/blog/categories/dev', '/blog/tags/tests']
    const status = await Promise.all(paths.map(async path => (await request(path)).status))
    await page.setExtraHTTPHeaders(headers)
    await page.goto(`${origin}/control/blog/manage/posts?id=${id}`, { waitUntil: 'networkidle', timeout: 20000 })
    await page.getByRole('button', { name: '文章设置' }).click()
    const drawer = page.getByRole('dialog', { name: '文章设置' })
    assert.equal(await drawer.getByText(/封面/u).count(), 0)
    assert.equal(await drawer.locator('#category [data-slot=select-value]').textContent(), '开发')
    await drawer.getByRole('button', { name: '移除标签 测试标签' }).waitFor()
    assert.deepEqual(status, [200, 200])
    const result = page.waitForResponse(`${origin}/-/blog/manage/posts/update`)
    await drawer.getByRole('button', { name: '保存更改' }).click()
    assert.equal((await result).status(), 200)
    assert.deepEqual((await db.query('SELECT tag_id FROM blog_post_tags WHERE post_id=$1', [id])).rows, [
      { tag_id: tagId },
    ])
  })
  await t.test('comment rows show reader profiles and omit author IDs from the page', async t => {
    const reader = randomUUID()
    const missing = randomUUID()
    const avatar = `${origin}/reader.svg`
    await db.query(
      "INSERT INTO users(id,email,password_hash,nick_name,avatar_url) VALUES($1,'guest@example.org','fixture','小船',$2)",
      [reader, avatar],
    )
    await db.query(
      `INSERT INTO blog_comments(post_id,user_id,content,status) VALUES
       ($1,$2,'来自小岛','rejected'), ($1,$3,'旧留言','rejected')`,
      [id, reader, missing],
    )
    await page.route(avatar, route =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>',
      }),
    )
    t.after(() => page.unroute(avatar))
    const response = await page.goto(`${origin}/control/blog/manage/comments?status=rejected`, {
      waitUntil: 'networkidle',
    })
    const html = await response?.text()
    assert.ok(html?.includes('小船') && !html.includes(reader) && !html.includes(missing))
    const rows = page.locator('tbody tr')
    const guest = rows.filter({ hasText: '来自小岛' })
    assert.ok(await guest.getByText('小船', { exact: true }).isVisible())
    assert.equal(await guest.locator('[data-slot="avatar-image"]').getAttribute('src'), avatar)
    const unknown = rows.filter({ hasText: '旧留言' })
    assert.ok(await unknown.getByText('读者', { exact: true }).isVisible())
    assert.ok(await unknown.locator('[data-slot="avatar-fallback"] svg').isVisible())
    assert.deepEqual(errors, [])
  })
  await db.query('UPDATE users SET level=1 WHERE id=$1', [userId])
  assert.equal((await request('/control/blog/manage/posts', { headers })).status, 403)
  assert.equal((await json('posts/options', {})).status, 403)
  assert.equal((await json('posts/archive', { id })).status, 403)
  await db.query('UPDATE users SET level=0 WHERE id=$1', [userId])
  assert.equal((await json('posts/archive', { id })).status, 403)
  const { getUserScopes } = await import('@9z/user-center-shared/scopes')
  const check = async () => getUserScopes(users.ctx.micro, userId, ['blog:posts:read'])
  const second = await start()
  await app.stop()
  assert.equal((await check())?.length, 1)
  await second.stop()
  assert.deepEqual(await check(), [])
  await start()
  assert.equal((await check())?.length, 1)
})
