import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { Browser } from 'playwright-core'
import type { ScopeCatalog } from '@9z/user-center-shared/scopes'

export async function checkOAuth(
  browser: Browser,
  origin: string,
  cookie: string,
  userId: string,
  id: string,
  password: string,
  categoryId: string,
) {
  const scopesApi = `${origin}/-/user-center/users/scopes`
  const json = { 'content-type': 'application/json' }
  const getBindings = async () => {
    const response = await fetch(`${scopesApi}?userId=${userId}`, { headers: { cookie } })
    assert.equal(response.status, 200)
    return (await response.json()) as { catalogs: ScopeCatalog[]; scopes: string[]; version: number }
  }
  let binding = await getBindings()
  for (let attempt = 0; attempt < 20 && !binding.catalogs.length; attempt++) {
    await delay(250)
    binding = await getBindings()
  }
  assert.equal(binding.catalogs[0]?.namespace, 'blog')
  const scopes = binding.catalogs[0].permissions.map(item => item.scope)
  assert.equal(scopes.length, 4)
  const change = async (add: string[], remove: string[]) => {
    const result = await fetch(scopesApi, {
      method: 'PATCH',
      headers: { ...json, cookie, origin, 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({ userId, add, remove, version: binding.version }),
    })
    assert.equal(result.status, 200)
    binding = await getBindings()
  }
  const panel = await browser.newPage({ viewport: { width: 375, height: 360 } })
  panel.setDefaultTimeout(6000)
  try {
    await panel.setExtraHTTPHeaders({ cookie })
    await panel.goto(`${origin}/control/user-center/users/list`, { waitUntil: 'networkidle' })
    await panel.getByRole('button', { name: '管理 reader@example.org', exact: true }).click()
    const dialog = panel.getByRole('dialog', { name: '账号管理' })
    const all = dialog.getByRole('checkbox', { name: /博客管理/ })
    await all.focus()
    const layout = await dialog.evaluate(element => ({
      fits: element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().width <= innerWidth,
      withinScreen: element.clientHeight <= innerHeight,
      themed: getComputedStyle(element).getPropertyValue('--surface').trim().length > 0,
    }))
    assert.deepEqual(layout, { fits: true, withinScreen: true, themed: true })
    await all.press('Space')
    assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 5)
    const patch = panel.waitForResponse(r => r.url() === scopesApi && r.request().method() === 'PATCH')
    await panel.route(`${scopesApi}?**`, route => route.fulfill({ status: 503, json: { error: '目录不可用' } }), {
      times: 1,
    })
    await dialog.getByRole('button', { name: '保存权限', exact: true }).click()
    assert.deepEqual(await (await patch).json(), { version: binding.version + 1, scopes: [...scopes].sort() })
    await dialog.getByText('权限已保存，目录刷新失败，请重新读取。', { exact: true }).waitFor()
    await dialog.getByText('已保存', { exact: true }).waitFor()
    await dialog.getByRole('button', { name: '重新读取', exact: true }).click()
    await dialog.getByRole('alert').waitFor({ state: 'hidden' })
    binding = await getBindings()
    assert.deepEqual(binding.scopes, [...scopes].sort())
  } finally {
    await panel.close()
  }
  const resource = `${origin}/mcp`
  const redirect_uri = `${origin}/test-callback`
  const registered = await fetch(`${resource}/oauth/register`, {
    method: 'POST',
    headers: json,
    body: JSON.stringify({
      client_name: 'Codex',
      redirect_uris: [redirect_uri],
      grant_types: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_method: 'none',
    }),
  })
  assert.equal(registered.status, 201)
  const { client_id } = await registered.json()
  const verifier = randomBytes(32).toString('base64url')
  const code_challenge = createHash('sha256').update(verifier).digest('base64url')
  const params = new URLSearchParams({
    client_id,
    redirect_uri,
    resource,
    response_type: 'code',
    state: 'state_test',
    code_challenge,
    code_challenge_method: 'S256',
  })
  const page = await browser.newPage({ viewport: { width: 390, height: 820 } })
  page.setDefaultTimeout(6000)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  try {
    await page.route(`${origin}/test-callback**`, route => route.fulfill({ body: 'callback' }))
    async function consent(action: '同意授权' | '拒绝') {
      const callback = page.waitForURL(`${origin}/test-callback**`)
      await page.getByRole('button', { name: action, exact: true }).click()
      await callback
      const result = new URL(page.url()).searchParams
      assert.equal(result.get('state'), 'state_test')
      assert.equal(result.get('iss'), origin)
      return result
    }
    const open = async (requested?: string[]) => {
      const query = new URLSearchParams(params)
      if (requested) query.set('scope', requested.join(' '))
      const response = await page.goto(`${resource}/oauth/authorize?${query}`, { waitUntil: 'networkidle' })
      assert.equal(response?.status(), 200, new URL(page.url()).pathname)
      if (new URL(page.url()).pathname === '/user-center/login') {
        await page.locator('#login-email').fill('reader@example.org')
        await page.locator('#login-password').fill(password)
        await page.getByRole('button', { name: '登录', exact: true }).click()
        await page.waitForURL(url => url.pathname === '/auth-center/continue', { waitUntil: 'networkidle' })
      }
      assert.equal(new URL(page.url()).searchParams.get('scene'), 'mcp')
      await page.getByRole('heading', { name: '「Codex」请求访问你的账户' }).waitFor()
    }
    await open()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.equal(await page.locator('main [data-slot="form-page-header"]').count(), 1)
    assert.equal(
      await page.locator('main [data-slot="badge"]').filter({ hasText: '高风险' }).count(),
      binding.catalogs[0].permissions.filter(item => item.risk === 'high').length,
    )
    for (const permission of binding.catalogs[0].permissions) {
      const item = page.getByRole('checkbox', { name: permission.title })
      assert.equal(await item.count(), 1, permission.scope)
      assert.equal(await item.isChecked(), permission.risk === 'normal', permission.scope)
    }
    const all = page.getByRole('checkbox', { name: /全选/ })
    assert.equal(await all.getAttribute('aria-checked'), 'mixed')
    await all.click()
    assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 6)
    await all.click()
    assert.equal(await page.getByRole('button', { name: '同意授权' }).isDisabled(), true)
    await page.getByText('至少选择一项权限才能同意授权。').waitFor()
    await page.getByRole('checkbox', { name: '查看文章' }).click()
    await page.getByRole('checkbox', { name: '编辑草稿' }).click()
    await change([], ['blog:posts:write'])
    const review = page.waitForResponse(
      response => response.url() === `${resource}/oauth/authorize` && response.request().method() === 'POST',
    )
    await page.getByRole('button', { name: '同意授权' }).click()
    assert.equal((await review).status(), 303)
    await page.getByText('权限已变化，请重新确认。').waitFor()
    assert.equal(await page.getByRole('checkbox', { name: '编辑草稿' }).count(), 0)
    assert.equal(await page.getByRole('checkbox', { name: '查看文章' }).isChecked(), true)
    const code = (await consent('同意授权')).get('code')
    await change(['blog:posts:write'], [])
    assert.ok(code)
    const redeem = (code: string, code_verifier = verifier) =>
      fetch(`${resource}/oauth/token`, {
        method: 'POST',
        body: new URLSearchParams({
          client_id,
          redirect_uri,
          code,
          grant_type: 'authorization_code',
          code_verifier,
          resource,
        }),
      })
    assert.equal((await redeem(code, 'a'.repeat(43))).status, 400)
    const response = await redeem(code)
    assert.equal(response.status, 200)
    const credentials = await response.json()
    assert.equal(credentials.scope, 'blog:posts:read')
    assert.ok(credentials.refresh_token)
    assert.equal((await redeem(code)).status, 400)
    const authorizationHeader = { authorization: `Bearer ${credentials.access_token}` }
    async function mcp(method: string, params: object = {}) {
      const result = await fetch(resource, {
        method: 'POST',
        headers: { ...json, ...authorizationHeader, accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      })
      assert.equal(result.status, 200)
      const message = await result.text()
      const frame = message.split('\n').find(line => line.startsWith('data:'))
      const parsed = JSON.parse(frame ? frame.slice(5) : message)
      assert.ok(parsed.result, JSON.stringify(parsed.error))
      return parsed.result
    }
    const initialized = await mcp('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'client', version: '1' },
    })
    assert.ok(initialized.capabilities.tools)
    const filter = { limit: 1, status: 'draft', categoryId }
    const list = await mcp('tools/call', { name: 'blog_posts_list', arguments: filter })
    assert.equal(list.isError, undefined)
    const { items, nextCursor } = JSON.parse(list.content[0].text)
    const tools = (await mcp('tools/list')).tools
    assert.deepEqual(tools.map((tool: { name: string }) => tool.name).sort(), ['blog_posts_list', 'blog_posts_read'])
    assert.deepEqual(
      items.map((item: { id: string }) => item.id),
      [id],
    )
    assert.equal(nextCursor, null)
    assert.ok(!('content' in items[0]))
    const result = await mcp('tools/call', { name: 'blog_posts_read', arguments: { id: items[0].id } })
    const detail = JSON.parse(result.content[0].text)
    assert.equal(detail.id, id)
    assert.ok(Buffer.byteLength(detail.content) > 65536)
    const post = (action: string, input: object, credentials: Record<string, string> = authorizationHeader) =>
      fetch(`${origin}/-/blog/manage/posts/${action}`, {
        method: 'POST',
        headers: { ...json, ...credentials },
        body: JSON.stringify(input),
      })
    const summaries = await post('list', filter)
    assert.equal(summaries.status, 200)
    assert.deepEqual(await summaries.json(), { items, nextCursor })
    assert.deepEqual(await (await post('list', {})).json(), { items, nextCursor })
    const article = await post('read', { id })
    assert.equal(article.status, 200)
    assert.deepEqual(await article.json(), detail)
    const tail = await mcp('tools/call', { name: 'blog_posts_list', arguments: { cursor: id } })
    assert.deepEqual(JSON.parse(tail.content[0].text), { items: [], nextCursor: null })
    assert.deepEqual(await (await post('list', { cursor: id })).json(), JSON.parse(tail.content[0].text))
    assert.equal((await post('read', { id }, {})).status, 401)
    assert.equal((await post('read', { id }, { cookie })).status, 200)
    assert.equal((await post('read', { id }, { cookie, authorization: 'Bearer invalid' })).status, 401)
    assert.equal((await mcp('tools/call', { name: 'blog_posts_read', arguments: { id: 'invalid' } })).isError, true)
    assert.equal((await post('read', { id: 'invalid' })).status, 400)
    assert.equal((await post('list', { limit: 0 })).status, 400)
    assert.equal((await mcp('tools/call', { name: 'blog_posts_delete', arguments: { id } })).isError, true)
    const publish = () => post('publish', { id }, { ...authorizationHeader, cookie })
    const insufficient = await publish()
    assert.equal(insufficient.status, 403)
    assert.match(insufficient.headers.get('www-authenticate') ?? '', /insufficient_scope.*blog:posts:publish/)
    await open(['blog:posts:read', 'blog:posts:publish'])
    assert.equal(await page.getByRole('checkbox', { name: '编辑草稿' }).count(), 0)
    assert.equal(await page.getByRole('checkbox', { name: '发布和归档' }).isChecked(), false)
    assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 1)
    assert.equal((await consent('拒绝')).get('error'), 'access_denied')
    assert.equal((await publish()).status, 403)
    await change([], ['blog:posts:read'])
    assert.equal((await mcp('tools/list')).tools.length, 0)
    assert.equal((await mcp('tools/call', { name: 'blog_posts_read', arguments: { id } })).isError, true)
    assert.equal((await post('read', { id })).status, 403)
    assert.equal((await post('list', {})).status, 403)
    await change(['blog:posts:read'], [])
    await open()
    await page.getByRole('checkbox', { name: '编辑草稿' }).click()
    await page.getByRole('checkbox', { name: '发布和归档' }).click()
    const next = (await consent('同意授权')).get('code')
    assert.ok(next)
    assert.equal((await publish()).status, 401)
    const newPair = await (await redeem(next)).json()
    assert.equal(newPair.scope, 'blog:posts:read blog:posts:write blog:posts:publish')
    await open()
    assert.equal(await page.getByRole('checkbox', { name: '发布和归档' }).isChecked(), false)
    assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 2)
    assert.equal((await consent('拒绝')).get('error'), 'access_denied')
    const form = new FormData()
    form.set('fields', JSON.stringify({ categoryId, title: '测试', summary: null, tagIds: [] }))
    form.set('content', new Blob(['文章内容'], { type: 'text/markdown' }), 'test.md')
    const audit = await fetch(`${origin}/-/blog/manage/posts/audit`, {
      method: 'POST',
      headers: { authorization: `Bearer ${newPair.access_token}` },
      body: form,
    })
    assert.equal(audit.status, 200)
    const refresh = (scope: string) =>
      fetch(`${resource}/oauth/token`, {
        method: 'POST',
        body: new URLSearchParams({
          client_id,
          resource,
          grant_type: 'refresh_token',
          refresh_token: newPair.refresh_token,
          scope,
        }),
      })
    assert.equal((await refresh('blog:posts:delete')).status, 400)
    const rotated = await (await refresh('blog:posts:read')).json()
    assert.equal(rotated.scope, 'blog:posts:read')
    assert.notEqual(rotated.refresh_token, newPair.refresh_token)
    const revoke = await fetch(`${resource}/oauth/revoke`, {
      method: 'POST',
      body: new URLSearchParams({ client_id, token: rotated.refresh_token }),
    })
    assert.equal(revoke.status, 200)
    assert.equal(
      (await fetch(resource, { method: 'POST', headers: { authorization: `Bearer ${rotated.access_token}` } })).status,
      401,
    )
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}
