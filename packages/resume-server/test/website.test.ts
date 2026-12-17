import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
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
import { createUserCenterApp } from '@9z/user-center-server'
import { startTestGateway } from '@9z/gateway-server/testing'
import { databaseUrl, startResume } from './support/application.ts'
import { emptyResumeDocument, RESUME_SHARE_THEMES, workspaceTag, type ResumeShare } from '../dist/protocol/contracts.js'
import { workspaceKey } from '../dist/http/identity.js'
import { chromium } from 'playwright-core'

test('resume through Gateway, PostgreSQL, user sessions, shared pages, PDF and control', {
  skip: !databaseUrl,
  timeout: 120000,
}, async t => {
  const { app, db, registry, directory, cleanup } = await startResume(t)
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
    adminId = randomUUID()
  await db.query(
    "INSERT INTO users(id,email,password_hash,level,nick_name) VALUES ($1,'owner@example.org','fixture',0,'作者'),($2,'admin@example.org','fixture',2,'管理员')",
    [ownerId, adminId],
  )
  const owner = await session(ownerId),
    manager = await session(adminId)
  const get = (path: string, cookie = '') => fetch(origin + path, { headers: { cookie }, redirect: 'manual' })
  const post = (path: string, body: unknown, cookie = owner, headers: Record<string, string> = {}) =>
    fetch(`${origin}/-/resume/${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { cookie, origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers },
    })
  const match = (userId: string, id?: string) => ({ 'if-match': workspaceTag(workspaceKey(userId), id) })
  async function ok(path: string, body: unknown, cookie = owner, headers?: Record<string, string>) {
    const response = await post(path, body, cookie, headers)
    const json = await response.json()
    assert.equal(response.status, 200, `${path} ${JSON.stringify(json.error)}`)
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
    return json.data
  }
  for (const path of ['/resume/edit', '/resume/preview']) {
    const response = await get(path)
    assert.equal(response.status, 302)
    assert.ok(decodeURIComponent(response.headers.get('location') ?? '').includes(path))
  }
  assert.equal((await post('manage/list', { page: 1 })).status, 403)
  assert.equal((await get('/resume/manage/list', manager)).status, 404)
  assert.equal((await get('/-/user-center/users/accounts', manager)).status, 404)
  await t.test('resume JSON uses the Gateway same-origin policy for browser and non-browser requests', async () => {
    const read = (headers: Record<string, string>) =>
      fetch(`${origin}/-/resume/workspace/read`, {
        method: 'POST',
        body: '{}',
        headers: { cookie: owner, 'content-type': 'application/json', ...headers },
      })
    assert.equal((await read({})).status, 200)
    assert.equal((await read({ origin })).status, 403)
    const blocked = await post('manage/list', { page: 1 }, manager, { 'sec-fetch-site': 'cross-site' })
    assert.equal(blocked.status, 403)
    assert.equal((await blocked.json()).code, 87006)
  })
  assert.deepEqual(await ok('workspace/read', {}), { resume: null })
  assert.equal((await post('workspace/read', {}, '')).status, 401)
  assert.equal((await post('workspace/read', { owner: adminId })).status, 400)
  assert.equal((await post('manage/delete', { id: randomUUID(), expectedRevision: 1 })).status, 403)
  assert.equal((await post('public/read', { code: 'bad' }, '')).status, 400)
  assert.equal((await get('/resume/view/bad')).status, 404)
  assert.equal((await get('/resume')).status, 404)
  assert.equal((await get('/resume/preview', owner)).status, 200)
  const draft = structuredClone(emptyResumeDocument)
  Object.assign(draft.basics, { name: '夏雨', title: '设计师', email: 'private@example.org' })
  draft.display.email = false
  draft.summary = '分享快照'
  const save = (expectedRevision: number, id?: string) =>
    post('draft/save', { expectedRevision, document: draft }, owner, match(ownerId, id))
  const initial = { expectedRevision: 0, document: draft }
  assert.equal((await post('draft/save', initial, '')).status, 401)
  assert.equal((await post('draft/save', initial)).status, 412)
  assert.equal((await ok('workspace/read', {})).resume, null)
  const results = await Promise.all([save(0), save(0)])
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
  const current = match(ownerId, (await ok('workspace/read', {})).resume.id)
  const first = await ok('draft/save', { document: draft, expectedRevision: 1 }, owner, current)
  assert.equal(first.revision, 1)
  await t.test('a valid owner session and If-Match cannot authorize a cross-site save', async () => {
    const input = { expectedRevision: first.revision, document: draft }
    const blocked = await post('draft/save', input, owner, { ...current, 'sec-fetch-site': 'cross-site' })
    assert.equal(blocked.status, 403)
    assert.equal((await blocked.json()).code, 87006)
  })
  const records: { code: string; share: ResumeShare }[] = []
  for (const theme of RESUME_SHARE_THEMES) {
    const item = await ok(
      'shares/create',
      { expectedRevision: 1, note: '初试', days: 7, theme: theme.id },
      owner,
      current,
    )
    records.push(item)
    const page = await get(`/resume/view/${item.code}`)
    assert.equal(page.status, 200)
    const html = await page.text()
    assert.ok(html.includes(`data-resume-theme="${theme.id}"`))
    assert.ok(html.includes(`href="/-/resume/pdf/${item.code}"`))
    assert.ok(!html.includes('private@example.org'))
  }
  assert.equal((await db.query('select * from resume_snapshots')).rowCount, 1)
  const { code, share } = records[0]
  await t.test('owner writes require If-Match and rejected requests leave the draft and shares intact', async () => {
    for (const [path, body] of [
      ['draft/save', { expectedRevision: 1, document: { ...draft, summary: '不应保存' } }],
      ['shares/create', { expectedRevision: 1, note: '', days: 7 }],
      ['shares/revoke', { id: share.id }],
      ['shares/revoke-all', {}],
      ['draft/delete', { expectedRevision: 1 }],
    ] as const) {
      const rejected = await post(path, body)
      assert.equal(rejected.status, 412, path)
      assert.equal((await rejected.json()).code, 87002)
    }
    assert.deepEqual((await ok('workspace/read', {})).resume, first)
    const list = await ok('shares/list', { page: 1 })
    assert.equal(list.total, records.length)
    assert.ok(list.items.every((item: ResumeShare) => item.status === 'active'))
  })
  const pdfPath = `/-/resume/pdf/${code}`
  const pdf = await get(pdfPath)
  assert.equal(pdf.status, 200)
  assert.equal(pdf.headers.get('content-type'), 'application/pdf')
  assert.ok(pdf.headers.get('content-disposition')?.includes('filename="resume.pdf"'))
  assert.equal(pdf.headers.get('cache-control'), 'private, no-store')
  const bytes = Buffer.from(await pdf.arrayBuffer())
  assert.equal(bytes.length, Number(pdf.headers.get('content-length')))
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-')
  assert.equal((await get(`${pdfPath}?x=1`)).status, 404)
  assert.equal((await get(`${pdfPath}/more`)).status, 404)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  cleanup.defer(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  page.setDefaultTimeout(8000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message.slice(0, 80)}`))
  await page.goto(`${origin}/resume/view/${code}`)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: '下载 PDF' }).click()
  assert.equal((await download).suggestedFilename(), '夏雨-简历.pdf')
  await page.context().setExtraHTTPHeaders({ cookie: owner })
  await page.goto(`${origin}/resume/edit`)
  await page.getByRole('heading', { name: '章节目录' }).waitFor()
  await page.getByRole('button', { name: '分享管理' }).click()
  await page.getByRole('dialog').getByText('6 条本页有效，共 6 条').waitFor()
  await page.keyboard.press('Escape')
  const nameButton = page.getByRole('button', { name: '编辑姓名' })
  assert.equal(await nameButton.getAttribute('data-slot'), 'button')
  const account = page.getByRole('button', { name: '账户菜单' })
  assert.equal((await account.boundingBox())?.width, 32)
  await nameButton.click()
  await page.getByLabel('姓名', { exact: true }).fill('临时预览')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: '预览', exact: true }).click()
  await page.getByRole('radio', { name: '松绿' }).click()
  await page.getByRole('button', { name: '开始预览' }).click()
  await page.locator('[data-resume-theme="sage"]').getByRole('heading', { name: '临时预览' }).waitFor()
  assert.equal(await page.getByRole('link', { name: '下载 PDF' }).count(), 0)
  assert.equal((await ok('workspace/read', {})).resume.document.basics.name, '夏雨')
  await page.getByRole('button', { name: '返回编辑' }).click()
  await nameButton.click()
  await page.getByLabel('姓名', { exact: true }).fill('夏雨')
  await page.keyboard.press('Enter')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '更多操作' }).click()
  await page.getByRole('menuitem', { name: '分享管理' }).click()
  await page.getByRole('dialog').getByText('6 条本页有效，共 6 条').waitFor()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.getByRole('button', { name: '编辑资料' }).click()
  await page.getByRole('dialog').getByLabel('所在城市').fill('上海')
  await t.test('the shared popover selects a leap day and a month without native date fields', async () => {
    const sheet = page.getByRole('dialog').first()
    assert.equal(await sheet.locator('input[type=date],input[type=month]').count(), 0)
    const birth = sheet.getByRole('button', { name: '生日', exact: true })
    const start = sheet.getByRole('button', { name: '参加工作时间', exact: true })
    const picker = page.locator('[data-slot=popover-content][data-state=open]')
    async function choose(label: string, text: string) {
      await picker.getByRole('combobox', { name: label }).click()
      await page.getByRole('option', { name: text, exact: true }).click()
    }
    await birth.click()
    await choose('年份', '2000 年')
    await choose('月份', '2 月')
    await picker.locator('[data-slot=calendar] button[data-day]').filter({ hasText: /^29$/ }).click()
    assert.match((await birth.textContent()) ?? '', /2000-02-29/)
    await start.click()
    await choose('年份', '2020 年')
    await picker.getByRole('button', { name: '7 月', exact: true }).click()
    assert.match((await start.textContent()) ?? '', /2020-07/)
    await start.click()
    await page.keyboard.press('Escape')
    await picker.waitFor({ state: 'hidden' })
    assert.match((await start.textContent()) ?? '', /2020-07/)
    await birth.click()
    await picker.locator('button[data-day="2000-02-29"]').click()
    assert.equal(await birth.textContent(), '2000-02-29')
    await birth.click()
    await picker.getByRole('button', { name: '清空' }).click()
    assert.ok(!((await birth.textContent()) ?? '').includes('2000'))
  })
  await page.getByRole('button', { name: '完成', exact: true }).click()
  await page.getByRole('button', { name: '保存草稿', exact: true }).click()
  await page.getByText('已保存 · 第 2 版').waitFor()
  const basic = (await ok('workspace/read', {})).resume.document.basics
  assert.equal(basic.birthDate, '')
  assert.equal(basic.workStartMonth, '2020-07')
  await page.getByRole('button', { name: '预览', exact: true }).click()
  await page.getByRole('button', { name: '开始预览' }).click()
  await page.getByRole('button', { name: '返回编辑' }).click()
  assert.deepEqual(errors, [])
  await page.getByRole('button', { name: '分享简历' }).click()
  await page.getByRole('radio', { name: '赤线' }).click()
  await page.getByLabel('分享备注').fill('公开样本')
  await page.getByRole('button', { name: '预览分享页面' }).click()
  await page.locator('[data-resume-theme="swiss"]').waitFor()
  assert.equal(await page.getByText('private@example.org').count(), 0)
  await page.getByRole('button', { name: '返回分享设置' }).click()
  await page.getByRole('button', { name: '生成分享链接' }).click()
  await page.getByRole('heading', { name: '分享链接已创建' }).waitFor()
  const link = await page.getByLabel('分享链接', { exact: true }).inputValue()
  assert.ok(link.startsWith(`${origin}/resume/view/`))
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#share-code').count(), 0)
  await page.getByRole('button', { name: '分享管理' }).click()
  await page.getByRole('dialog').getByText('公开样本').waitFor()
  await page.getByRole('button', { name: '撤销', exact: true }).first().click()
  await page.getByRole('button', { name: '确认撤销' }).click()
  await page.getByRole('dialog').getByText('已撤销').waitFor()
  assert.equal((await fetch(link)).status, 404)
  await page.keyboard.press('Escape')
  await page.context().setExtraHTTPHeaders({ cookie: manager })
  await t.test('status filters keep the tabs and table in place during and after a request', async () => {
    const tabs = page.getByRole('tablist', { name: '筛选分享状态' })
    const position = async () => ({
      tabs: (await tabs.boundingBox())?.y,
      table: (await page.locator('table').boundingBox())?.y,
      columns: await page.locator('thead th').evaluateAll(heads => heads.map(head => head.getBoundingClientRect().x)),
    })
    for (const [menu, path, width, filter, empty] of [
      ['list', 'manage/list', 1440, '有分享', '无分享'],
      ['shares', 'manage/shares/list', 390, '已撤销', '已过期'],
    ] as const) {
      await page.setViewportSize({ width, height: 960 })
      await page.goto(`${origin}/control/resume/manage/${menu}`)
      await tabs.waitFor()
      const before = await position()
      const url = `${origin}/-/resume/${path}`
      let during: Awaited<ReturnType<typeof position>> | undefined
      await page.route(
        url,
        async route => {
          await page.locator('[inert] table').waitFor()
          during = await position()
          await route.continue()
        },
        { times: 1 },
      )
      const response = page.waitForResponse(url)
      await tabs.getByRole('tab', { name: filter }).click()
      assert.equal((await response).status(), 200)
      await page.locator('[inert] table').waitFor({ state: 'detached' })
      assert.deepEqual({ during, after: await position() }, { during: before, after: before }, menu)
      await tabs.getByRole('tab', { name: empty }).click()
      await page.getByText('没有匹配的记录').waitFor()
      assert.deepEqual(await position(), before)
      await page.getByRole('button', { name: '清除筛选' }).click()
      await page.getByRole('row').nth(1).waitFor()
      assert.equal(await tabs.getByRole('tab', { name: '全部' }).getAttribute('aria-selected'), 'true')
      assert.deepEqual(await position(), before)
    }
    await page.setViewportSize({ width: 1440, height: 960 })
  })
  for (const site of [origin, `http://localhost:${new URL(origin).port}`]) {
    await page.goto(`${site}/control/resume/manage/list`)
    await page.getByRole('columnheader', { name: '分享次数' }).waitFor()
    const resumeMenu = page.getByRole('button', { name: '简历', exact: true })
    assert.equal(await resumeMenu.locator('svg.lucide-file-user').count(), 1)
    const detail = page.waitForResponse(`${site}/-/resume/manage/read`)
    await page.getByRole('button', { name: '查看夏雨的简历' }).click()
    assert.equal((await detail).status(), 200, site)
    await page.getByRole('dialog').getByText('当前版本').waitFor()
    assert.deepEqual(errors, [])
    await page.keyboard.press('Escape')
  }
  await page.getByRole('link', { name: '查看夏雨的分享' }).click()
  await page.getByRole('tab', { name: '已撤销' }).click()
  await page.getByRole('button', { name: '查看公开样本的分享详情' }).click()
  await page.getByRole('dialog').getByText('分享快照', { exact: true }).waitFor()
  assert.equal(await page.getByRole('dialog').getByText('private@example.org').count(), 0)
  await page.keyboard.press('Escape')
  assert.deepEqual(errors, [])
  draft.summary = '后续草稿'
  for (let index = 0; index < 9; index++)
    draft.workExperiences.push({
      id: randomUUID(),
      company: '测试',
      position: '设计',
      startMonth: '',
      endMonth: '',
      current: false,
      description: '',
    })
  let remaining = 262144 - Buffer.byteLength(JSON.stringify(draft))
  for (const item of draft.workExperiences) {
    const length = Math.min(9900, Math.floor(remaining / 3))
    item.description = '文'.repeat(length)
    remaining -= length * 3
  }
  draft.workExperiences[draft.workExperiences.length - 1].description += 'x'.repeat(remaining)
  assert.equal(Buffer.byteLength(JSON.stringify(draft)), 262144)
  const large = await ok('draft/save', { expectedRevision: 2, document: draft }, owner, current)
  assert.equal(large.revision, 3)
  assert.deepEqual(large.document, draft)
  assert.deepEqual((await ok('workspace/read', {})).resume, large)
  assert.ok((await (await get('/resume/edit', owner)).text()).includes('后续草稿'))
  draft.summary += 'x'
  assert.equal((await save(3, first.id)).status, 400)
  const oversized = { document: 'x'.repeat(524288), expectedRevision: 3 }
  assert.equal((await post('draft/save', oversized, owner, current)).status, 413)
  assert.equal((await ok('public/read', { code }, '')).document.summary, '分享快照')
  assert.equal((await ok('manage/list', { page: 1, keyword: 'owner@', hasShares: true }, manager)).total, 1)
  assert.equal((await ok('manage/read', { id: first.id }, manager)).document.summary, '后续草稿')
  assert.equal((await ok('manage/shares/list', { page: 1, status: 'active' }, manager)).total, 6)
  assert.equal((await post('shares/revoke', { id: share.id }, manager, match(adminId))).status, 404)
  await ok('shares/revoke', { id: share.id }, owner, current)
  assert.equal((await get(pdfPath)).status, 404)
  assert.equal((await get(`/resume/view/${code}`)).status, 404)
  const history = await ok('manage/shares/read', { id: share.id }, manager)
  assert.equal(history.document.summary, '分享快照')
  assert.equal(history.share.status, 'revoked')
  assert.ok(!JSON.stringify(history).includes('private@example.org'))
  await db.query('update resume_shares set expires_at=now() where id=$1', [records[1].share.id])
  assert.equal((await get(`/resume/view/${records[1].code}`)).status, 404)
  assert.equal((await get(`/-/resume/pdf/${records[1].code}`)).status, 404)
  const expired = await ok('manage/shares/list', { page: 1, status: 'expired', theme: 'navy' }, manager)
  assert.equal(expired.total, 1)
  assert.equal(expired.items[0].share.id, records[1].share.id)
  for (let i = 0; i < 14; i++) await ok('shares/create', { expectedRevision: 3, note: '跨页', days: 1 }, owner, current)
  const historyPage = await ok('shares/list', { page: 2 })
  assert.equal(historyPage.total, 21)
  assert.equal(historyPage.items.length, 1)
  assert.ok(!JSON.stringify(historyPage).includes(code))
  const filter = { resumeId: first.id, page: 2, keyword: '跨页' }
  assert.equal((await ok('manage/shares/list', filter, manager)).items.length, 4)
  await ok('shares/revoke-all', {}, owner, current)
  assert.equal((await ok('manage/shares/list', { page: 1, status: 'revoked' }, manager)).total, 21)
  assert.equal((await get(`/resume/view/${records[2].code}`)).status, 404)
  const active = await ok('shares/create', { expectedRevision: 3, note: '最终', days: 30 }, owner, current)
  assert.equal((await post('manage/delete', { id: first.id, expectedRevision: 2 }, manager)).status, 409)
  await db.query('update users set level=1 where id=$1', [adminId])
  const denied = await get('/control/resume/manage/list', manager)
  assert.equal(denied.status, 403)
  assert.match(await denied.text(), /data-site-layout="control"/u)
  assert.equal((await post('manage/list', { page: 1 }, manager)).status, 403)
  await db.query('update users set level=0 where id=$1', [adminId])
  assert.equal((await post('manage/list', { page: 1 }, manager)).status, 403)
  await db.query('update users set level=2 where id=$1', [adminId])
  await page.goto(`${origin}/control/resume/manage/list`)
  await page.getByRole('button', { name: '删除夏雨的简历' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: '取消' }).click()
  assert.equal((await ok('manage/list', { page: 1 }, manager)).total, 1)
  await page.getByRole('button', { name: '删除夏雨的简历' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: '永久删除' }).click()
  await page.getByText('暂无简历', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  for (const table of ['resumes', 'resume_snapshots', 'resume_shares'])
    assert.equal((await db.query(`SELECT 1 FROM ${table}`)).rowCount, 0)
  assert.equal((await get(`/-/resume/pdf/${active.code}`)).status, 404)

  const small = structuredClone(emptyResumeDocument)
  Object.assign(small.basics, { name: '样本甲', title: '工程师' })
  small.workExperiences.push({
    id: randomUUID(),
    company: '示例公司',
    position: '',
    startMonth: '',
    endMonth: '',
    current: false,
    description: '',
  })
  const sample = await ok('draft/save', { expectedRevision: 0, document: small }, owner, match(ownerId))
  await t.test('private forms cannot accept input before hydration', async () => {
    const ssr = await browser.newPage({ javaScriptEnabled: false })
    try {
      await ssr.context().setExtraHTTPHeaders({ cookie: manager })
      for (const [path, label] of [
        ['/resume/edit', '编辑姓名'],
        ['/control/resume/manage/list', '搜索'],
      ]) {
        await ssr.goto(origin + path)
        assert.ok(
          await ssr
            .locator(`[aria-label="${label}"]`)
            .first()
            .evaluate(el => !!el.closest('[inert]')),
        )
      }
    } finally {
      await ssr.close()
    }
  })
  await t.test('invalid persisted data never passes for an invalid request or a blank draft', async () => {
    await db.query("UPDATE resumes SET draft_document='{}' WHERE id=$1", [sample.id])
    try {
      const response = await post('workspace/read', {})
      assert.equal(response.status, 503)
      assert.equal((await response.json()).code, 87005)
      assert.equal((await get('/resume/edit', owner)).status, 503)
      assert.equal((await post('manage/read', { id: sample.id }, manager)).status, 503)
    } finally {
      await db.query('UPDATE resumes SET draft_document=$1 WHERE id=$2', [small, sample.id])
    }
  })
  await t.test('failed filters cannot leave an unrelated draft available for deletion', async () => {
    await page.goto(`${origin}/control/resume/manage/list`)
    const remove = page.getByRole('button', { name: '删除样本甲的简历' })
    await remove.waitFor()
    await page.route('**/-/resume/manage/list', route => route.fulfill({ status: 503, json: { error: '筛选失败' } }), {
      times: 1,
    })
    await page.getByRole('tab', { name: '有分享' }).click()
    await page.getByText('筛选失败').waitFor()
    assert.equal(await remove.count(), 0)
    await page.getByRole('button', { name: '刷新', exact: true }).click()
    await page.getByText('没有匹配的记录').waitFor()
  })
  await page.context().setExtraHTTPHeaders({ cookie: owner })
  const saveButton = page.getByRole('button', { name: '保存草稿', exact: true })
  await t.test('an expired web session takes the user back through login on the next action', async () => {
    await page.goto(`${origin}/resume/edit`)
    await page.context().setExtraHTTPHeaders({})
    try {
      const pending = page.waitForResponse('**/-/resume/shares/list')
      await page.getByRole('button', { name: '分享管理' }).click()
      assert.equal((await pending).status(), 401)
      await page.waitForURL('**/user-center/login**')
      assert.equal(await page.getByRole('heading', { name: '我的简历' }).count(), 0)
    } finally {
      await page.context().setExtraHTTPHeaders({ cookie: owner })
    }
  })
  await t.test('retrying a failed share page fetches the requested page', async () => {
    const headers = match(ownerId, sample.id)
    for (let i = 1; i <= 21; i++)
      await ok('shares/create', { expectedRevision: 1, days: 1, note: `样本 ${i}` }, owner, headers)
    await page.goto(`${origin}/resume/edit`)
    await page.getByRole('button', { name: '分享管理' }).click()
    const next = page.getByRole('button', { name: '下一页' })
    await next.waitFor()
    await page.route('**/-/resume/shares/list', route => route.abort(), { times: 1 })
    await next.click()
    const retry = page.waitForRequest('**/-/resume/shares/list')
    await page.getByRole('button', { name: '重新读取' }).click()
    assert.equal((await retry).postDataJSON().page, 2)
    await page.getByText('样本 1', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
  })
  await t.test('the inline name field accepts 160 Unicode code points', async () => {
    await page.goto(`${origin}/resume/edit`)
    await nameButton.click()
    const field = page.getByLabel('姓名', { exact: true })
    const name = '𠮷'.repeat(160)
    await field.fill(name)
    const accepted = (await field.inputValue()) === name
    await page.keyboard.press('Escape')
    assert.ok(accepted)
  })
  await t.test('an old tab cannot overwrite another signed-in owner at the same revision', async () => {
    const other = structuredClone(small)
    other.basics.name = '样本乙'
    const saved = await ok('draft/save', { expectedRevision: 0, document: other }, manager, match(adminId))
    const headers = match(adminId, saved.id)
    const { share } = await ok('shares/create', { expectedRevision: 1, days: 7, note: '' }, manager, headers)
    await page.goto(`${origin}/resume/edit`)
    await nameButton.click()
    await page.getByLabel('姓名', { exact: true }).fill('未保存的甲')
    await page.keyboard.press('Enter')
    await page.context().setExtraHTTPHeaders({ cookie: manager })
    try {
      const pending = page.waitForResponse('**/-/resume/draft/save')
      await saveButton.click()
      const response = await pending
      assert.equal(response.status(), 412)
      const tag = response.request().headers()['if-match']
      assert.ok(tag && !tag.includes(ownerId))
      await page.getByText('样本乙', { exact: true }).first().waitFor()
      for (const [operation, body] of [
        ['workspace/read', {}],
        ['draft/delete', { expectedRevision: 1 }],
        ['shares/create', { expectedRevision: 1, days: 7, note: '' }],
        ['shares/list', { page: 1 }],
        ['shares/revoke', { id: share.id }],
        ['shares/revoke-all', {}],
      ] as const) {
        assert.equal((await post(operation, body, manager, { 'if-match': tag })).status, 412, operation)
      }
      const list = await ok('shares/list', { page: 1 }, manager)
      assert.equal(list.total, 1)
      assert.equal(list.items[0].status, 'active')
      assert.deepEqual((await ok('workspace/read', {}, manager)).resume, saved)
      await ok('draft/delete', { expectedRevision: 1 }, manager, headers)
      await ok('draft/save', { expectedRevision: 0, document: other }, manager, match(adminId))
      const stale = page.waitForResponse('**/-/resume/shares/list')
      await page.getByRole('button', { name: '分享管理' }).click()
      assert.equal((await stale).status(), 412)
      const staleTag = (await stale).request().headers()['if-match']
      assert.equal((await post('draft/delete', { expectedRevision: 1 }, manager, { 'if-match': staleTag })).status, 412)
      assert.equal((await ok('workspace/read', {}, manager)).resume.revision, 1)
      await page.getByText('样本乙', { exact: true }).first().waitFor()
    } finally {
      await page.context().setExtraHTTPHeaders({ cookie: owner })
    }
  })
  await t.test('first save binds the new ID and a revision conflict preserves local input', async () => {
    const existing = (await ok('workspace/read', {}, manager)).resume
    await ok('draft/delete', { expectedRevision: existing.revision }, manager, match(adminId, existing.id))
    await page.context().setExtraHTTPHeaders({ cookie: manager })
    try {
      await page.goto(`${origin}/resume/edit`)
      await nameButton.click()
      await page.getByLabel('姓名', { exact: true }).fill('首存')
      await page.keyboard.press('Enter')
      const firstSave = page.waitForResponse('**/-/resume/draft/save')
      await saveButton.click()
      await page.getByText('已保存 · 第 1 版').waitFor()
      const firstTag = (await firstSave).request().headers()['if-match']
      assert.ok(firstTag.endsWith(':"'))
      assert.equal(
        (await post('draft/save', { expectedRevision: 0, document: small }, manager, { 'if-match': firstTag })).status,
        409,
      )
      const created = (await ok('workspace/read', {}, manager)).resume
      const next = await ok('draft/save', { expectedRevision: 1, document: small }, manager, match(adminId, created.id))
      await nameButton.click()
      await page.getByLabel('姓名', { exact: true }).fill('冲突输入')
      await page.keyboard.press('Enter')
      const conflict = page.waitForResponse('**/-/resume/draft/save')
      await saveButton.click()
      assert.equal((await conflict).status(), 409)
      assert.ok((await conflict).request().headers()['if-match'].includes(next.id))
      await page.getByText('版本冲突', { exact: true }).waitFor()
      assert.equal(await nameButton.textContent(), '冲突输入')
      await page.getByRole('button', { name: '读取最新版本' }).click()
      await page.getByRole('alertdialog').getByRole('button', { name: '读取最新版本' }).click()
      await page.getByText('已保存 · 第 2 版').waitFor()
      assert.equal(await nameButton.textContent(), small.basics.name)
    } finally {
      await page.context().setExtraHTTPHeaders({ cookie: owner })
    }
  })
  await t.test('saving within the undo window still allows restoring just the deleted item', async () => {
    await page.goto(`${origin}/resume/edit`)
    const remove = page.getByRole('button', { name: '删除示例公司' })
    await page.getByRole('button', { name: '编辑示例公司' }).click()
    const end = page.getByRole('button', { name: '结束月份' })
    await end.click()
    await page.getByRole('button', { name: '本月', exact: true }).click()
    await page.getByRole('checkbox', { name: '至今' }).click()
    assert.ok(await end.isDisabled())
    assert.equal(await end.textContent(), '选择月份')
    await page.getByRole('button', { name: '完成', exact: true }).click()
    await remove.click()
    await page.getByRole('button', { name: '删除条目' }).click()
    await saveButton.click()
    await page.getByText('已保存 · 第 2 版').waitFor()
    const undo = page.getByRole('button', { name: '撤销', exact: true })
    assert.equal(await undo.count(), 1)
    await undo.click()
    await remove.waitFor()
    await page.getByText('有未保存的修改').waitFor()
  })
  assert.deepEqual(errors, [])
})
