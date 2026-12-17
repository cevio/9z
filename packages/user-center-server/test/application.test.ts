import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createHomeApp } from '@9z/home-server'
import { createAdminApp } from '@9z/admin-server'
import { listAdminNavigation } from '@9z/admin-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { userCenter, userCenterUsersListPath } from '@9z/user-center-shared'
import { getUserLevel, getUserProfile, userProfileMethod } from '@9z/user-center-shared/users'
import { ConfigCenterServer } from '@ainess/config-center-server'
import { createMicroClient } from '@ainess/micro'
import { RegistryClient, type RpcAddress } from '@ainess/registry-client'
import { RegistryServer } from '@ainess/registry-server'
import { RpcError } from '@ainess/rpc'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { createUserCenterApp } from '../dist/app.js'
import { startTestGateway } from '@9z/gateway-server/testing'
import { checkPasskeys, checkSharedLogin } from './support/passkeys.ts'
import { listenSmtp } from './support/smtp.ts'

const host = '127.0.0.1'
const databaseUrl = process.env.USER_CENTER_PG_TEST_URL
const sessionCookieName = '__Host-9z_session'
const authStartPath = '/auth-center/start'
const continuePath = '/auth-center/continue'
const loginPath = '/user-center/login'
const usersListPath = '/control/user-center/users/list'
const usersMenuIcon =
  /<svg\b[^>]*class="[^"]*\blucide-users(?:\s|")[^>]*>(?:(?!<\/svg>)[\s\S])*<\/svg><span>用户<\/span>/u

const authCenterSource = `
import { createAuthCenterApp } from '@9z/auth-center-server'
const [host, port] = process.argv.slice(1)
const service = await createAuthCenterApp({ host, port: Number(port) }, {
  authorizationStarts: {
    fixture: async (_ctx, request) => request.rawQuery.target?.[0] === 'fixture'
      ? { status: 302, location: '/fixture' }
      : { status: 400 },
  },
}).start()
process.once('SIGTERM', async () => {
  await service.stop()
  process.disconnect()
})
process.send('listening')
`

async function startTestAuthCenter(registry: RpcAddress, cleanup: AsyncDisposableStack) {
  const child = spawn(
    process.execPath,
    ['--conditions=react-server', '--input-type=module', '-e', authCenterSource, registry.host, String(registry.port)],
    {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    },
  )
  const stop = async () => {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
    const exited = once(child, 'exit', { signal: AbortSignal.timeout(10_000) })
    child.kill('SIGTERM')
    const [code] = await exited
    assert.equal(code, 0)
  }
  cleanup.defer(stop)
  const signal = AbortSignal.timeout(10_000)
  await Promise.race([
    once(child, 'message', { signal }),
    once(child, 'exit', { signal }).then(([code]) => {
      throw new Error(`Test Auth Center exited before listening: ${code}`)
    }),
  ])
  return stop
}

function responseCookie(response: Response, name: string) {
  return response.headers.getSetCookie().find(value => value.startsWith(`${name}=`))
}

function cookiePair(value: string) {
  return value.split(';', 1)[0]
}

function withReturnTo(path: string, target: string) {
  return target === '/' ? path : `${path}?${new URLSearchParams({ returnTo: target }).toString()}`
}

function loginFlowCookie(response: Response, loginChallenge: string) {
  const name = `__Secure-9z_flow-${loginChallenge}`
  const flowCookies = response.headers.getSetCookie().filter(cookie => cookie.startsWith(`${name}=`))
  assert.equal(flowCookies.length, 1)
  const [value] = flowCookies
  assert.match(value, /; Path=\/-\/user-center(?:;|$)/u)
  assert.match(value, /; HttpOnly(?:;|$)/u)
  assert.match(value, /; Secure(?:;|$)/u)
  return cookiePair(value)
}

async function launchChrome(probe: TestContext) {
  const browser = await chromium.launch({ channel: 'chrome' }).catch(error => {
    if (!error.message.includes("Chromium distribution 'chrome' is not found")) throw error
    probe.skip('Google Chrome is required for browser navigation')
  })
  if (browser) probe.after(() => browser.close())
  return browser
}

test('the Gateway serves and completes the user center workflow', { skip: !databaseUrl }, async t => {
  const cleanup = new AsyncDisposableStack()
  t.after(() => cleanup.disposeAsync())

  const schema = `user_center_test_${randomBytes(8).toString('hex')}`
  const alternateSchema = `${schema}_alternate`
  const db = new pg.Client({ connectionString: databaseUrl })
  await db.connect()
  cleanup.defer(() => db.end())
  await db.query(`CREATE SCHEMA "${schema}"`)
  cleanup.defer(async () => {
    await db.query(`DROP SCHEMA IF EXISTS "${alternateSchema}" CASCADE`)
    await db.query(`DROP SCHEMA "${schema}" CASCADE`)
  })

  const directory = await mkdtemp(join(tmpdir(), '9z-user-center-'))
  cleanup.defer(() => rm(directory, { recursive: true, force: true }))
  const socket = join(directory, 'redis.sock')
  const clusterNodes = process.env.USER_CENTER_TEST_REDIS_NODES
  if (!clusterNodes) {
    const redis = spawn(
      'redis-server',
      ['--port', '0', '--unixsocket', socket, '--save', '', '--appendonly', 'no', '--dir', directory],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    )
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

  const listener = createServer().listen(0, host)
  await once(listener, 'listening')
  const address = listener.address()
  assert.ok(address && typeof address !== 'string')
  const passkeyOrigin = `http://localhost:${address.port}`
  const smtp = await listenSmtp()
  cleanup.defer(() => smtp.close())
  await writeFile(
    join(directory, 'gateway.config.yaml'),
    JSON.stringify({ http: { port: address.port, uploadDirectory: join(directory, 'uploads') } }),
  )
  await writeFile(
    join(directory, 'redis.config.yaml'),
    clusterNodes ? `startupNodes: ${clusterNodes}\n` : `path: ${JSON.stringify(socket)}\n`,
  )
  const databaseConfigFile = join(directory, 'typeorm.config.yaml')
  const databaseConfig = { type: 'postgres', url: databaseUrl, schema, installExtensions: false, synchronize: true }
  await writeFile(databaseConfigFile, JSON.stringify(databaseConfig))
  const accountFile = join(directory, 'user-center.config.yaml')
  const accountSettings = {
    verification: { secret: randomBytes(32).toString('hex') },
    smtp: { ...smtp.address, tls: 'none', from: { name: 'Example', address: 'accounts@example.com' } },
  }
  await writeFile(
    accountFile,
    JSON.stringify({ ...accountSettings, passkey: { rpId: 'localhost', origins: [passkeyOrigin] } }),
  )

  listener.close()
  await once(listener, 'close')
  const registry = await RegistryServer.listen({ host, port: 0 })
  cleanup.defer(() => registry.close())
  const center = await ConfigCenterServer.listen({ directory, registry: registry.address, host, port: 0 })
  cleanup.defer(() => center.close())
  const origin = await startTestGateway(registry.address, cleanup, directory)
  const observer = await RegistryClient.connect(registry.address)
  cleanup.defer(() => observer.close())
  const userQueries = createMicroClient({ discovery: observer.discovery })
  cleanup.defer(() => userQueries.close())
  const users = await createUserCenterApp(registry.address).start()
  cleanup.defer(() => users.stop())
  const { account, adminUsers } = users.ctx.userCenterView
  assert.equal(account.render, adminUsers.render)
  assert.deepEqual(adminUsers.target, { ...account.target, entryId: 'admin-users' })
  async function tables() {
    const result = await db.query(
      'SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = $1 ORDER BY tablename',
      [schema],
    )
    return result.rows.map(row => row.tablename)
  }
  assert.deepEqual(await tables(), ['user_passkeys', 'user_scopes', 'users'])
  const passkeyColumns = await db.query(
    `SELECT column_name, udt_name, is_nullable FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = 'user_passkeys' ORDER BY column_name`,
    [schema],
  )
  assert.deepEqual(
    passkeyColumns.rows.map(row => [row.column_name, row.udt_name, row.is_nullable]),
    [
      ['aaguid', 'uuid', 'YES'],
      ['backed_up', 'bool', 'NO'],
      ['backup_eligible', 'bool', 'NO'],
      ['created_at', 'timestamptz', 'NO'],
      ['credential_id', 'text', 'NO'],
      ['id', 'uuid', 'NO'],
      ['last_used_at', 'timestamptz', 'YES'],
      ['name', 'varchar', 'NO'],
      ['public_key', 'bytea', 'NO'],
      ['rp_id', 'varchar', 'NO'],
      ['sign_count', 'int8', 'NO'],
      ['transports', '_text', 'YES'],
      ['updated_at', 'timestamptz', 'NO'],
      ['user_id', 'uuid', 'NO'],
    ],
  )
  const home = await createHomeApp(registry.address).start()
  cleanup.defer(() => home.stop())
  const initialTables = await tables()
  const admin = await createAdminApp(registry.address).start()
  cleanup.defer(() => admin.stop())

  await t.test('publishes a direct users link to Admin and redirects guests who open the Admin list', async () => {
    const timeout = AbortSignal.timeout(5000)
    let snapshot = (await listAdminNavigation(userQueries)).find(record => record.namespace === userCenter)
    while (!snapshot) {
      await delay(50, undefined, { signal: timeout })
      snapshot = (await listAdminNavigation(userQueries, { signal: timeout })).find(
        record => record.namespace === userCenter,
      )
    }
    assert.deepEqual(snapshot, {
      namespace: userCenter,
      revision: 3,
      entries: [{ id: 'users', title: '用户', icon: 'users', path: userCenterUsersListPath }],
    })

    const url = `${usersListPath}?page=2`
    const response = await fetch(origin + url, { redirect: 'manual' })
    assert.equal(response.status, 302)
    assert.equal(response.headers.get('location'), authStartLocation(AuthorizationScene.Web, url))
    assert.equal(response.headers.get('cache-control'), 'no-store')
  })

  await t.test('serves a login navigation stream on the existing Gateway URL', async () => {
    const navigationType = 'application/vnd.ainess.rsc-navigation.v1'
    const url = `${origin}${withReturnTo(loginPath, '/favorites')}`
    const response = await fetch(url, { headers: { accept: navigationType } })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type')?.split(';')[0], navigationType)
    const stream = await response.text()
    assert.match(stream, /"page":"login"/u)
    assert.match(stream, /"siteName":"个人网站"/u)
    assert.match(stream, /"returnTo":"\/favorites"/u)
  })

  await t.test('login renders the passkey and email choices only on the configured host', async () => {
    const response = await fetch(passkeyOrigin + loginPath)
    assert.equal(response.status, 200)
    const html = (await response.text()).split('</form>', 1)[0]
    assert.ok(html.includes('使用通行密钥登录</button>'))
    assert.ok(html.includes('或使用邮箱登录'))
    assert.ok(html.includes('>登录</button>'))
    assert.ok(!html.includes('检查登录状态'))
    const legacy = await fetch(origin + loginPath, { headers: { 'x-forwarded-host': new URL(passkeyOrigin).host } })
    assert.ok(!(await legacy.text()).includes('使用通行密钥登录'))
  })

  const pages = {
    login: { title: '登录账号', inputs: ['email'], password: true },
    register: { title: '注册账号', inputs: ['nick_name', 'email'], password: true },
    'forgot-password': { title: '找回密码', inputs: ['email'], password: false },
  }
  for (const [path, { title, inputs, password }] of Object.entries(pages)) {
    const url = `${origin}/user-center/${path}`
    const response = await fetch(url)
    assert.equal(response.status, 200, path)
    const html = await response.text()
    assert.match(html, new RegExp(`<h1\\b[^>]*>${title}</h1>`, 'u'))
    assert.doesNotMatch(html, /<(?:header|nav)[ >]/u)
    assert.match(html, /<form\b[^>]*\bmethod="post"/u)
    assert.match(html, /\bdata-ui-theme="site"/u)
    assert.match(html, /<svg\b[^>]*\blucide-gallery-vertical-end\b/u, path)
    assert.ok(html.includes('data-slot="form-page-header"'), path)
    assert.ok(!html.includes('user-center-page'), path)
    assert.match(html, /\bdata-slot="field-group"/u)
    assert.match(html, /\bdata-slot="field-label"/u)
    assert.match(html, /<button\b(?=[^>]*\btype="submit")(?=[^>]*\bdata-size="default")(?=[^>]*\bdata-slot="button")/u)
    assert.match(
      html,
      /<button\b(?=[^>]*\btype="submit")(?=[^>]*\sdisabled="")/u,
      `${path} should block native form submission before hydration`,
    )
    for (const name of inputs) {
      const input = new RegExp(`<input\\b(?=[^>]*\\bname="${name}")(?=[^>]*\\bdata-slot="input")`, 'u')
      assert.match(html, input, `${path} should render ${name} through the Input component`)
    }
    if (password) {
      assert.match(html, /\bdata-slot="input-group"/u)
      assert.match(html, /<input\b(?=[^>]*\bname="password")(?=[^>]*\bdata-slot="input-group-control")/u)
    }
    if (path === 'register') {
      assert.match(
        html,
        /<input\b(?=[^>]*\bname="code")(?=[^>]*\bautocomplete="one-time-code")(?=[^>]*\bdata-input-otp)/iu,
      )
      assert.equal(html.match(/data-slot="input-otp-group"/gu)?.length, 2)
      assert.equal(html.match(/data-slot="input-otp-slot"/gu)?.length, 6)
      assert.ok(html.includes('已有账号？'))
      assert.match(html, /<input\b(?=[^>]*name="nick_name")(?=[^>]*required="")(?=[^>]*maxLength="80")/iu)
    }
    if (path === 'login') {
      assert.match(html, /<button\b[^>]*\btype="submit"[^>]*><svg\b[^>]*\bdata-slot="spinner"/u)
      const stylesheets = [
        ...html.matchAll(/<link\b[^>]*\bdata-ainess-rsc-style[^>]*\bhref="(\/-\/rsc\/assets\/[^"\s]+\.css)"/gu),
      ]
      assert.ok(stylesheets.length > 0, 'The Gateway should link the published login stylesheet')
      for (const [, href] of stylesheets) {
        const stylesheet = await fetch(`${origin}${href}`)
        assert.equal(stylesheet.status, 200, href)
        assert.match(stylesheet.headers.get('content-type') ?? '', /^text\/css\b/u)
        assert.ok((await stylesheet.text()).trim(), href)
      }
    }
    assert.equal((await fetch(url, { method: 'HEAD' })).status, 200)
  }
  assert.equal((await fetch(`${origin}/user-center/unknown`)).status, 404)
  assert.equal((await fetch(`${origin}/~${loginPath}`, { redirect: 'manual' })).status, 404)

  const post = async (path: string, body: object, cookie?: string) => {
    const response = await fetch(`${origin}/-/user-center/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(cookie && { cookie }),
      },
      body: JSON.stringify(body),
    })
    assert.equal(
      response.headers.get('cache-control'),
      'no-store',
      `${path} returned ${response.status}: ${await response.clone().text()}`,
    )
    return response
  }

  function get(path: string, cookie?: string) {
    return fetch(`${origin}${path}`, {
      redirect: 'manual',
      headers: cookie ? { cookie } : undefined,
    })
  }

  const returnTo = '/favorites'
  const authStartWithoutTarget = `${authStartPath}?scene=web`
  const authStartWithReturnTo = `${authStartPath}?${new URLSearchParams({ scene: 'web', returnTo }).toString()}`
  const continueWithReturnTo = withReturnTo(continuePath, returnTo)
  const loginRequest = { scene: AuthorizationScene.Web, params: { returnTo } }

  await t.test('account links preserve the destination before the browser loads JavaScript', async () => {
    const loginHtml = await (await get(withReturnTo(loginPath, returnTo))).text()
    for (const page of ['register', 'forgot-password']) {
      const next = withReturnTo(`/user-center/${page}`, returnTo)
      assert.ok(loginHtml.includes(`href="${next}"`), `missing server-rendered link to ${next}`)
      const nextHtml = await (await get(next)).text()
      assert.ok(nextHtml.includes(`href="${authStartWithReturnTo.replace('&', '&amp;')}"`))
      assert.match(nextHtml, /<a\b(?=[^>]*href="\/auth-center\/start\?)[^>]*target="_self"/u)
    }
  })

  async function assertAuthorizationUnavailable() {
    const response = await post('login', loginRequest)
    assert.equal(response.status, 503)
    assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/u)
    assert.equal(typeof (await response.json()).error, 'string')
    assert.deepEqual(response.headers.getSetCookie(), [])
  }

  const userCenterPeers = await observer.discovery.list({ service: 'user-center' })
  assert.equal(userCenterPeers.length, 1)
  assert.deepEqual(await observer.discovery.list({ service: 'auth-center' }), [])
  await assertAuthorizationUnavailable()
  const loggedOut = await get(loginPath, `${sessionCookieName}=stale`)
  assert.equal(loggedOut.status, 200)
  assert.match(await loggedOut.text(), /<form\b/u)
  assert.equal((await get('/user-center/complete-profile')).status, 404)

  let stopAuthCenter = await startTestAuthCenter(registry.address, cleanup)
  const authCenterPeers = await observer.discovery.list({ service: 'auth-center' })
  assert.equal(authCenterPeers.length, 1)
  assert.notDeepEqual(authCenterPeers, userCenterPeers)
  const privateRoute = await fetch(`${origin}/-/auth-center/authorization/web`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(loginRequest),
  })
  assert.equal(privateRoute.status, 404)
  assert.deepEqual(privateRoute.headers.getSetCookie(), [])

  await t.test('profile requires Web login and returns to the private profile page', async () => {
    const path = '/user-center/profile'
    for (const method of ['GET', 'HEAD']) {
      const response = await fetch(`${origin}${path}?returnTo=/other`, { method, redirect: 'manual' })
      assert.equal(response.status, 302)
      assert.equal(response.headers.get('location'), authStartLocation(AuthorizationScene.Web, path))
      assert.equal(response.headers.get('cache-control'), 'no-store')
    }
  })

  const guestStart = await get(authStartWithReturnTo)
  assert.equal(guestStart.status, 302)
  assert.equal(guestStart.headers.get('cache-control'), 'no-store')
  const loginLocation = guestStart.headers.get('location')
  assert.ok(loginLocation)
  const startLogin = new URL(loginLocation, origin)
  assert.equal(startLogin.origin, origin)
  assert.equal(startLogin.pathname, loginPath)
  assert.deepEqual(startLogin.searchParams.getAll('returnTo'), [returnTo])
  const [loginChallenge] = startLogin.searchParams.getAll('loginChallenge')
  assert.equal(startLogin.searchParams.getAll('loginChallenge').length, 1)
  assert.match(loginChallenge, /^[A-Za-z0-9_-]{43}$/u)
  const flow = { loginChallenge, flowCookie: loginFlowCookie(guestStart, loginChallenge) }
  assert.equal(responseCookie(guestStart, sessionCookieName), undefined)
  assert.equal((await get(startLogin.pathname + startLogin.search, flow.flowCookie)).status, 200)

  await t.test('login validation, OTP entry and stale registration responses after back navigation', async probe => {
    const browser = await launchChrome(probe)
    if (!browser) return
    const page = await browser.newPage()
    const login = page.getByRole('button', { name: '登录', exact: true })
    await page.goto(origin + loginPath)
    await login.waitFor()
    const form = page.locator('form')
    const email = form.getByLabel('邮箱', { exact: true })
    const password = form.getByLabel('密码', { exact: true })
    const register = form.locator('[data-slot="field-description"]').getByRole('link', { name: '注册账号' })
    assert.equal(await form.getByRole('heading', { name: '登录账号' }).count(), 1)
    assert.equal(await register.count(), 1)
    assert.equal(await login.getAttribute('data-size'), 'default')
    assert.equal(await email.getAttribute('autocomplete'), 'username')
    assert.equal(await password.getAttribute('autocomplete'), 'current-password')
    await login.click()
    await form.getByText('请填写邮箱。').waitFor()
    assert.equal(await email.getAttribute('aria-invalid'), 'true')
    await email.fill('late@example.com')
    await login.click()
    await form.getByText('请填写密码。').waitFor()
    assert.equal(await password.getAttribute('aria-invalid'), 'true')
    const reveal = form.getByRole('button', { name: '显示密码' })
    await reveal.click()
    assert.equal(await password.getAttribute('type'), 'text')
    await reveal.click()
    assert.equal(await password.getAttribute('type'), 'password')

    await register.click()
    await page.locator('#register-nickname').fill('测试读者')
    await page.locator('#register-email').fill('late@example.com')
    await page.locator('#register-password').fill('example-password')
    const registration = `${origin}/-/user-center/register`
    await page.route(registration, route => route.fulfill({ json: { ok: true }, headers: { 'retry-after': '60' } }), {
      times: 1,
    })
    await page.getByRole('button', { name: '发送验证码' }).click()
    await page.getByText('验证码已发送，请查收邮件。').waitFor()
    const code = form.getByLabel('邮箱验证码', { exact: true })
    assert.ok(await code.evaluate(input => input === document.activeElement))
    await page.keyboard.type('0x12')
    assert.equal(await code.inputValue(), '012')
    await form.getByRole('button', { name: '注册并继续' }).click()
    await form.getByText('请输入 6 位数字验证码。').waitFor()
    assert.equal(await code.getAttribute('aria-invalid'), 'true')
    assert.equal(await form.locator('[data-slot="input-otp-slot"][aria-invalid=true]').count(), 6)
    await page.locator('#register-email').fill('other@example.com')
    assert.equal(await code.inputValue(), '')
    assert.equal(
      await form
        .locator('[data-slot="input-otp-slot"]')
        .allTextContents()
        .then(values => values.join('')),
      '',
    )
    await code.fill('001234')

    await page.route(registration, async route => {
      assert.equal(route.request().postDataJSON().nick_name, '测试读者')
      assert.equal(route.request().postDataJSON().code, '001234')
      await page.goBack()
      await login.waitFor()
      await route.fulfill({ json: { ok: true } })
    })
    const response = page.waitForResponse(registration)
    await page.getByRole('button', { name: '注册并继续' }).click()
    await (await response).finished()
    await page.waitForLoadState('networkidle')
    assert.equal(page.url(), origin + loginPath)
    assert.equal(await page.getByText('注册成功').count(), 0)

    await page.getByRole('link', { name: '忘记密码？' }).click()
    await page.route(`${origin}/-/user-center/forgot-password`, route => route.fulfill({ json: { ok: true } }))
    await form.getByLabel('注册邮箱').fill('test@example.com')
    await form.getByRole('button', { name: '发送验证码' }).click()
    await form.getByRole('heading', { name: '设置新密码' }).waitFor()
    assert.equal(await form.locator('[data-slot="input-otp-slot"]').count(), 6)
    await code.fill('002345')
    await page.setViewportSize({ width: 320, height: 640 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await form.getByRole('button', { name: '更换邮箱' }).click()
    await form.getByRole('button', { name: '发送验证码' }).click()
    await code.waitFor()
    assert.equal(await code.inputValue(), '')
    await code.fill('002345')
    await form.getByLabel('新密码', { exact: true }).fill('new-password')
    await form.getByLabel('确认新密码').fill('not-the-same')
    await form.getByRole('button', { name: '重置密码' }).click()
    await form.getByText('两次输入的新密码需要一致。').waitFor()
    await form.getByLabel('确认新密码').fill('new-password')
    await form.getByRole('button', { name: '重置密码' }).click()
    await page.getByRole('heading', { name: '密码已重置' }).waitFor()
    assert.equal(await page.getByRole('link', { name: '返回登录' }).count(), 1)
  })

  const fixture = await get(`${authStartPath}?scene=fixture&target=fixture`)
  assert.equal(fixture.status, 302)
  assert.equal(fixture.headers.get('location'), '/fixture')

  for (const invalidStart of [
    authStartPath,
    `${authStartPath}?scene=oidc`,
    `${authStartWithoutTarget}&scene=web`,
    `${authStartWithoutTarget}&returnTo=${encodeURIComponent('https://example.com/')}`,
  ]) {
    const rejected = await get(invalidStart)
    assert.equal(rejected.status, 400, invalidStart)
    assert.equal(rejected.headers.get('location'), null)
    assert.deepEqual(rejected.headers.getSetCookie(), [])
  }

  const guest = await get(continueWithReturnTo)
  assert.equal(guest.status, 302)
  assert.equal(guest.headers.get('location'), authStartWithReturnTo)
  assert.deepEqual(guest.headers.getSetCookie(), [])
  const guestWithoutTarget = await get(`${continuePath}?returnTo=`)
  assert.equal(guestWithoutTarget.status, 302)
  assert.equal(guestWithoutTarget.headers.get('location'), authStartWithoutTarget)
  const externalContinue = await get(withReturnTo(continuePath, 'https://example.com/'))
  assert.equal(externalContinue.status, 404)
  assert.equal(externalContinue.headers.get('location'), null)

  async function beginWebLogin(returnTo: string) {
    const response = await post('login', { scene: AuthorizationScene.Web, params: { returnTo } })
    assert.equal(response.status, 200)
    const result = await response.json()
    assert.equal(result.ok, true)
    assert.equal(result.loginRequired, true)
    assert.ok(typeof result.loginChallenge === 'string' && result.loginChallenge.length > 0)
    assert.equal(responseCookie(response, sessionCookieName), undefined)
    return { loginChallenge: result.loginChallenge, flowCookie: loginFlowCookie(response, result.loginChallenge) }
  }

  function deliveredCode() {
    const message = smtp.messages.at(-1)
    assert.ok(message)
    const split = message.split(/\r?\n\r?\n/u)
    const body = split.slice(1).join('\n\n')
    const readable = /Content-Transfer-Encoding: base64/iu.test(split[0])
      ? Buffer.from(body, 'base64').toString()
      : body
    const code = /\b\d{6}\b/u.exec(readable)?.[0]
    assert.ok(code)
    return code
  }

  const email = `accounts-${schema}@example.com`
  const password = 'example-password'
  const wrongCode = (code: string) => (code === '000000' ? '999999' : '000000')
  assert.deepEqual(Object.values(AuthorizationScene), ['web', 'mcp'])
  assert.equal((await post('login', { scene: AuthorizationScene.MCP, params: { returnTo } })).status, 400)
  const unknownScene = await post('login', { scene: 'unknown', params: { returnTo } })
  assert.equal(unknownScene.status, 400)
  assert.equal((await unknownScene.json()).field, 'scene')
  assert.deepEqual(unknownScene.headers.getSetCookie(), [])
  assert.equal(
    (await post('login', { scene: AuthorizationScene.Web, params: { returnTo: 'https://example.com/' } })).status,
    400,
  )
  const otherFlow = await beginWebLogin('/other')
  assert.notEqual(flow.loginChallenge, otherFlow.loginChallenge)
  assert.notEqual(flow.flowCookie, otherFlow.flowCookie)
  assert.equal((await post('login', { email, password })).status, 401)
  assert.equal((await post('profile', { nick_name: '未认证' })).status, 401)
  const registrationMail = await post('register', { email: email.toUpperCase() })
  assert.equal(registrationMail.status, 200)
  const registrationWait = Number(registrationMail.headers.get('retry-after'))
  assert.ok(registrationWait > 0 && registrationWait <= 60)
  const registrationCode = deliveredCode()
  const blockedRegistrationMail = await post('register', { email })
  assert.equal(blockedRegistrationMail.status, 429)
  const remainingWait = Number(blockedRegistrationMail.headers.get('retry-after'))
  assert.ok(remainingWait > 0 && remainingWait <= registrationWait)
  const nickname = '示例用户'
  const registration = { email, password, code: registrationCode }
  for (const input of [
    registration,
    { ...registration, nick_name: '  ' },
    { ...registration, nick_name: 'a'.repeat(81) },
  ]) {
    const rejected = await post('register', input)
    assert.equal(rejected.status, 400)
    assert.equal((await rejected.json()).field, 'nick_name')
  }
  assert.equal(
    (await post('register', { ...registration, nick_name: nickname, code: wrongCode(registrationCode) })).status,
    400,
  )
  const registered = await post('register', { ...registration, nick_name: `  ${nickname}  ` })
  assert.equal(registered.status, 200)
  const registeredUser = await db.query<{ id: string; level: number }>(
    `SELECT id, level FROM "${schema}".users WHERE email = $1`,
    [email],
  )
  assert.equal(registeredUser.rows[0]?.level, 0)
  const { id: userId } = registeredUser.rows[0]
  const registeredProfile = {
    userId,
    nick_name: nickname,
    avatar_url: null,
    bio: null,
    website_url: null,
    level: 0,
  }
  await t.test('serves cached profiles and current access levels only through Micro', async () => {
    const missingUser = { userId: randomUUID() }
    assert.equal(await getUserProfile(userQueries, missingUser), null)
    assert.equal(await getUserLevel(userQueries, missingUser.userId), null)
    assert.deepEqual(await getUserProfile(userQueries, { userId: userId.toUpperCase() }), registeredProfile)
    await db.query(`UPDATE "${schema}".users SET bio = $1, level=2 WHERE id = $2`, ['Only in PostgreSQL', userId])
    assert.deepEqual(await getUserProfile(userQueries, { userId }), registeredProfile)
    assert.equal(await getUserLevel(userQueries, userId), 2)
    await assert.rejects(userQueries.request(userCenter, userProfileMethod, Buffer.from('{"userId":"invalid"}')), {
      code: 'INVALID_ARGUMENT',
    })
    for (const operation of ['profile', 'access-level']) {
      const path = `/user-center/users/${operation}`
      assert.equal(
        (
          await fetch(`${origin}/-${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ userId }),
          })
        ).status,
        404,
      )
      assert.equal((await fetch(`${origin}${path}?userId=${userId}`)).status, 404)
    }
  })
  assert.deepEqual(await registered.json(), { ok: true })
  assert.deepEqual(registered.headers.getSetCookie(), [])
  assert.equal(registered.headers.get('etag'), null)

  const otherEmail = `second-${schema}@example.com`
  assert.equal((await post('register', { email: otherEmail })).status, 200)
  const otherRegistration = await post('register', {
    email: otherEmail,
    password,
    code: deliveredCode(),
    nick_name: '另一位用户',
  })
  assert.equal(otherRegistration.status, 200)
  await t.test('passkeys authenticate the credential owner through the existing Web flow', async probe => {
    const browser = await launchChrome(probe)
    if (!browser) return
    const other = await post('login', { email: otherEmail, password })
    const otherCookie = responseCookie(other, sessionCookieName)
    assert.ok(otherCookie)
    const {
      rows: [second],
    } = await db.query(`SELECT id FROM "${schema}".users WHERE email=$1`, [otherEmail])
    await checkPasskeys(browser, userQueries, passkeyOrigin, {
      email,
      password,
      userId,
      otherId: second.id,
      otherCookie: cookiePair(otherCookie),
      async setForbidden(forbidden) {
        await db.query(`UPDATE "${schema}".users SET forbidden = $1 WHERE id = $2`, [forbidden, userId])
      },
    })
    const stored = await db.query(`SELECT * FROM "${schema}".user_passkeys WHERE user_id=$1`, [userId])
    assert.equal(stored.rowCount, 1)
    const key = stored.rows[0]
    assert.equal(key.rp_id, 'localhost')
    assert.ok(key.public_key.byteLength > 0)
    assert.equal(key.last_used_at, null)
  })
  const resumed = await post('login', { email, password })
  assert.equal(resumed.status, 200)
  assert.deepEqual(await resumed.json(), { ok: true, redirectTo: continuePath })
  const beforeReset = responseCookie(resumed, sessionCookieName)
  assert.ok(beforeReset)
  for (let attempt = 0; attempt < 10; attempt++) {
    assert.equal((await post('login', { email, password: 'wrong-password' })).status, 401)
  }
  assert.equal((await post('login', { email, password })).status, 429)

  const deliveries = smtp.messages.length
  const unknownReset = await post('forgot-password', { email: `unknown-${schema}@example.com` })
  assert.equal(unknownReset.status, 200)
  assert.equal(unknownReset.headers.get('retry-after'), '60')
  assert.equal(smtp.messages.length, deliveries)
  const boundKeys = async () =>
    (await db.query(`SELECT id,credential_id,public_key FROM "${schema}".user_passkeys WHERE user_id=$1`, [userId]))
      .rows
  const priorKeys = await boundKeys()
  const resetMail = await post('forgot-password', { email })
  assert.equal(resetMail.status, 200)
  assert.equal(resetMail.headers.get('retry-after'), unknownReset.headers.get('retry-after'))
  assert.deepEqual(await resetMail.json(), await unknownReset.json())
  const resetCode = deliveredCode()
  const reset = { email, code: resetCode, password: 'new-password' }
  assert.equal((await post('forgot-password', { ...reset, confirmation: 'mismatch' })).status, 400)
  assert.equal((await post('forgot-password', { ...reset, confirmation: 'new-password' })).status, 200)
  assert.deepEqual(await boundKeys(), priorKeys)
  assert.equal((await get(continuePath, cookiePair(beforeReset))).status, 302)

  const loginInput = { email, password: 'new-password', loginChallenge: flow.loginChallenge }
  const invalidFlow = await post('login', loginInput, otherFlow.flowCookie)
  assert.ok(invalidFlow.status >= 400 && invalidFlow.status < 500)
  assert.equal(responseCookie(invalidFlow, sessionCookieName), undefined)
  const incorrectPassword = await post('login', { ...loginInput, password }, flow.flowCookie)
  assert.equal(incorrectPassword.status, 401)
  assert.equal(responseCookie(incorrectPassword, sessionCookieName), undefined)

  const recovered = await post('login', loginInput, flow.flowCookie)
  assert.equal(recovered.status, 200)
  assert.deepEqual(await recovered.json(), { ok: true, redirectTo: continueWithReturnTo })
  const sessionCookie = responseCookie(recovered, sessionCookieName)
  assert.ok(sessionCookie)
  assert.match(sessionCookie, /; Path=\/(?:;|$)/u)
  assert.match(sessionCookie, /; HttpOnly(?:;|$)/u)
  assert.match(sessionCookie, /; Secure(?:;|$)/u)
  const session = cookiePair(sessionCookie)
  const existingBio = '公开简介'
  const profileInput = { expectedUserId: userId, nick_name: nickname, bio: existingBio }
  assert.equal((await post('profile', { ...profileInput, level: 0 }, session)).status, 400)
  assert.equal((await post('profile', { ...profileInput, nick_name: ' ' }, session)).status, 400)
  assert.equal((await post('profile', profileInput, session)).status, 200)
  assert.equal(await getUserLevel(userQueries, userId), 2)
  await db.query(`UPDATE "${schema}".users SET bio = $1, level=0 WHERE id = $2`, [
    'Changed outside User Center',
    userId,
  ])
  try {
    assert.deepEqual(await getUserProfile(userQueries, { userId: userId.toUpperCase() }), {
      ...registeredProfile,
      nick_name: nickname,
      bio: existingBio,
      level: 2,
    })
    assert.equal(await getUserLevel(userQueries, userId), 0)
  } finally {
    await db.query(`UPDATE "${schema}".users SET bio = $1, level=2 WHERE id = $2`, [existingBio, userId])
  }
  await t.test('serves the owned users page in the Admin shell and rechecks the current role', async () => {
    const overview = await get('/control/overview', session)
    assert.equal(overview.status, 200)
    const overviewHtml = await overview.text()
    assert.match(overviewHtml, /data-site-layout="control"/u)
    assert.ok(usersMenuIcon.test(overviewHtml), 'Admin overview shows the published icon beside 用户')
    const usersLink = /<a\b(?=[^>]*data-slot="sidebar-menu-button")[^>]*href="\/control\/user-center\/users\/list"/u
    assert.match(overviewHtml, usersLink)
    assert.doesNotMatch(overviewHtml, /href="\/user-center\/users\/list"/u)

    const list = await get(usersListPath, session)
    assert.equal(list.status, 200)
    assert.equal(list.headers.get('cache-control'), 'no-store')
    const listHtml = await list.text()
    assert.match(listHtml, /data-site-layout="control"/u)
    assert.match(listHtml, /<title>用户列表 · 后台<\/title>/u)
    assert.match(listHtml, usersLink)
    assert.doesNotMatch(
      listHtml,
      /<a\b(?=[^>]*data-slot="sidebar-menu-sub-button")[^>]*href="\/control\/user-center\//u,
    )
    assert.ok(usersMenuIcon.test(listHtml), 'Admin users list shows the published icon beside 用户')
    assert.match(listHtml, /data-slot="breadcrumb-page"[^>]*>用户<\//u)
    assert.match(listHtml, /<a\b(?=[^>]*aria-current="page")[^>]*href="\/control\/user-center\/users\/list"[^>]*>/u)
    assert.match(listHtml, /<link\b[^>]*data-ainess-rsc-style[^>]*href="\/-\/rsc\/assets\/user-center\//u)
    assert.match(listHtml, /data-slot="card"/u)
    assert.doesNotMatch(listHtml, /<table\b|data-slot="pagination"/u)
    assert.ok(listHtml.includes(`aria-label="管理 ${email}"`))
    const scopeUrl = `/-/user-center/users/scopes?userId=${userId}`
    assert.equal((await get(scopeUrl)).status, 401)
    const crossSiteUpdate = await fetch(origin + scopeUrl, {
      method: 'PATCH',
      headers: { cookie: session, 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
      body: JSON.stringify({ userId, version: 0, add: [], remove: [] }),
    })
    assert.equal(crossSiteUpdate.status, 403)
    const permissions = await get(scopeUrl, session)
    assert.equal(permissions.status, 200)
    assert.deepEqual(await permissions.json(), { version: 0, scopes: [], catalogs: [] })
    assert.doesNotMatch(listHtml, /password_hash/u)
    for (const bad of ['limit=0', 'limit=101', 'limit=1&limit=2', 'page=1&page=2']) {
      assert.equal((await get(`${usersListPath}?${bad}`, session)).status, 400)
    }
    const emptyPage = await get(`${usersListPath}?page=2`, session)
    assert.equal(emptyPage.status, 200)
    assert.match(await emptyPage.text(), /data-slot="empty"/u)
    const secondPage = await get(`${usersListPath}?page=2`, session)
    assert.equal(secondPage.status, 200)
    assert.match(await secondPage.text(), /href="\/control\/user-center\/users\/list\?page=1"/u)
    assert.equal((await get(`${usersListPath}?page=0`, session)).status, 400)

    const head = await fetch(origin + usersListPath, {
      method: 'HEAD',
      headers: { cookie: session },
      redirect: 'manual',
    })
    assert.equal(head.status, 200)
    assert.equal(await head.text(), '')

    for (const path of [
      '/user-center/users/list',
      '/control/user-center',
      '/control/user-center/users/missing',
      '/control/user-center/login',
    ]) {
      assert.equal((await get(path, session)).status, 404, path)
    }

    await db.query(`UPDATE "${schema}".users SET level=0 WHERE id = $1`, [userId])
    try {
      const forbidden = await get(usersListPath, session)
      assert.equal(forbidden.status, 403)
      assert.ok(!(await forbidden.text()).includes(email))
    } finally {
      await db.query(`UPDATE "${schema}".users SET level=2 WHERE id = $1`, [userId])
    }
  })
  const signedInStart = await get(authStartWithReturnTo, session)
  assert.equal(signedInStart.status, 302)
  assert.equal(signedInStart.headers.get('location'), continueWithReturnTo)
  assert.equal(signedInStart.headers.get('cache-control'), 'no-store')
  assert.deepEqual(signedInStart.headers.getSetCookie(), [])
  const authorized = await get(continueWithReturnTo, session)
  assert.equal(authorized.status, 200)
  const continueHtml = await authorized.text()
  assert.match(continueHtml, /<h1\b[^>]*>已登录<\/h1>/u)
  assert.match(continueHtml, /<svg\b[^>]*\blucide-gallery-vertical-end\b/u)
  assert.ok(continueHtml.includes('点击「继续」返回之前的页面。'))
  assert.ok(!continueHtml.includes('前往首页'))
  assert.ok(!continueHtml.includes('lucide-arrow-right'))
  const continueLink = /<a\b[^>]*href="\/favorites"[^>]*>(.*?)<\/a>/su.exec(continueHtml)
  assert.ok(continueLink)
  assert.equal(continueLink[1].replace(/<[^>]*>/gu, '').trim(), '继续')
  const homeContinue = await (await get(continuePath, session)).text()
  assert.ok(homeContinue.includes('点击「继续」前往首页。'))
  assert.match(homeContinue, /<a\b[^>]*href="\/"[^>]*>继续<\/a>/u)
  const unsafeContinue = await get(withReturnTo(continuePath, '//example.com/'), session)
  assert.equal(unsafeContinue.status, 404)
  assert.equal(unsafeContinue.headers.get('location'), null)
  const signedInLogin = await get(loginPath, session)
  assert.equal(signedInLogin.status, 302)
  assert.equal(signedInLogin.headers.get('location'), continuePath)
  assert.equal(signedInLogin.headers.get('cache-control'), 'no-store')
  const signedInLoginHead = await fetch(`${origin}${loginPath}`, {
    method: 'HEAD',
    headers: { cookie: session },
    redirect: 'manual',
  })
  assert.equal(signedInLoginHead.status, 302)
  assert.equal(signedInLoginHead.headers.get('location'), continuePath)
  assert.equal(signedInLoginHead.headers.get('cache-control'), 'no-store')
  const loginWithTarget = await get(withReturnTo(loginPath, returnTo), session)
  assert.equal(loginWithTarget.status, 302)
  assert.equal(loginWithTarget.headers.get('location'), continueWithReturnTo)
  const reuse = await post('login', loginRequest, session)
  assert.equal(reuse.status, 200)
  assert.deepEqual(await reuse.json(), { ok: true, redirectTo: continueWithReturnTo })
  assert.equal(responseCookie(reuse, sessionCookieName), undefined)
  const replay = await post('login', loginInput, flow.flowCookie)
  assert.ok(replay.status >= 400 && replay.status < 500)
  assert.equal(responseCookie(replay, sessionCookieName), undefined)
  const continued = await post(
    'login',
    { ...loginInput, loginChallenge: otherFlow.loginChallenge },
    otherFlow.flowCookie,
  )
  assert.equal(continued.status, 200)
  assert.deepEqual(await continued.json(), { ok: true, redirectTo: withReturnTo(continuePath, '/other') })
  const continuedCookie = responseCookie(continued, sessionCookieName)
  assert.ok(continuedCookie)
  const signedOutSession = cookiePair(continuedCookie)
  assert.notEqual(signedOutSession, session)

  await t.test('logout revokes only the current browser session and can be safely retried', async () => {
    const logoutPath = '/-/auth-center/logout'
    const logoutWithoutTarget = `${logoutPath}?scene=web`
    const logoutWithReturnTo = `${logoutWithoutTarget}&${new URLSearchParams({ returnTo })}`
    function logout(path: string, cookie?: string, headers?: HeadersInit, method = 'DELETE') {
      const requestHeaders = new Headers(headers)
      if (cookie) requestHeaders.set('cookie', cookie)
      return fetch(`${origin}${path}`, { method, headers: requestHeaders, redirect: 'manual' })
    }

    async function assertLoggedOut(response: Response, redirectTo: string) {
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await response.json(), { ok: true, redirectTo })
      const [clearing] = response.headers.getSetCookie()
      assert.equal(response.headers.getSetCookie().length, 1)
      const [clearedCookie, ...attributes] = clearing.split(';').map(value => value.trim())
      assert.equal(clearedCookie, `${sessionCookieName}=`)
      for (const attribute of ['Path=/', 'Max-Age=0', 'HttpOnly', 'Secure', 'SameSite=Lax']) {
        assert.ok(attributes.includes(attribute), `missing ${attribute} on clearing cookie`)
      }
      assert.equal(
        attributes.some(attribute => /^domain=/iu.test(attribute)),
        false,
      )
    }
    await assertLoggedOut(
      await logout(logoutWithReturnTo, signedOutSession, { origin, 'sec-fetch-site': 'same-origin' }),
      returnTo,
    )
    await assertLoggedOut(await logout(logoutWithReturnTo, signedOutSession), returnTo)
    await assertLoggedOut(await logout(logoutWithoutTarget), '/')

    for (const path of [
      logoutPath,
      `${logoutPath}?scene=oidc`,
      `${logoutWithoutTarget}&scene=web`,
      `${logoutWithReturnTo}&returnTo=%2Fother`,
      `${logoutWithoutTarget}&returnTo=${encodeURIComponent('https://example.com/')}`,
    ]) {
      const invalid = await logout(path, session)
      assert.equal(invalid.status, 400, path)
      assert.deepEqual(invalid.headers.getSetCookie(), [])
    }
    const wrongMethod = await logout(logoutWithReturnTo, session, undefined, 'GET')
    assert.equal(wrongMethod.status, 405)
    assert.equal(wrongMethod.headers.get('allow'), 'DELETE')
    assert.deepEqual(wrongMethod.headers.getSetCookie(), [])
    const unknown = await logout(`${logoutPath}/unknown?scene=web`, session)
    assert.equal(unknown.status, 404)
    assert.deepEqual(unknown.headers.getSetCookie(), [])
    const crossSiteHeaders: HeadersInit[] = [{ 'sec-fetch-site': 'cross-site' }, { origin: 'https://other.example' }]
    for (const headers of crossSiteHeaders) {
      const forbidden = await logout(logoutWithReturnTo, session, headers)
      assert.equal(forbidden.status, 403)
      assert.deepEqual(forbidden.headers.getSetCookie(), [])
    }

    const peerStart = await get(authStartWithReturnTo, session)
    assert.equal(peerStart.status, 302)
    assert.equal(peerStart.headers.get('location'), continueWithReturnTo)
    assert.equal((await get(continueWithReturnTo, session)).status, 200)

    const signedOutStart = await get(authStartWithReturnTo, signedOutSession)
    assert.equal(signedOutStart.status, 302)
    const freshLocation = signedOutStart.headers.get('location')
    assert.ok(freshLocation)
    const freshLogin = new URL(freshLocation, origin)
    assert.equal(freshLogin.origin, origin)
    assert.equal(freshLogin.pathname, loginPath)
    assert.deepEqual(freshLogin.searchParams.getAll('returnTo'), [returnTo])
    const freshChallenge = freshLogin.searchParams.get('loginChallenge')
    assert.ok(freshChallenge)
    const noCookieStart = await get(authStartWithReturnTo)
    assert.equal(noCookieStart.status, 302)
    assert.equal(noCookieStart.headers.get('location')?.split('?', 1)[0], loginPath)

    const freshFlowCookie = loginFlowCookie(signedOutStart, freshChallenge)
    const fresh = await post('login', { ...loginInput, loginChallenge: freshChallenge }, freshFlowCookie)
    assert.equal(fresh.status, 200)
    assert.deepEqual(await fresh.json(), { ok: true, redirectTo: continueWithReturnTo })
    const freshCookie = responseCookie(fresh, sessionCookieName)
    assert.ok(freshCookie)
    assert.notEqual(cookiePair(freshCookie), signedOutSession)
    const freshContinue = await get(continueWithReturnTo, cookiePair(freshCookie))
    assert.equal(freshContinue.status, 200)
    assert.match(await freshContinue.text(), /<a\b[^>]*href="\/favorites"/u)
  })

  const loggedIn = await post('login', { email, password: 'new-password' })
  assert.equal(loggedIn.status, 200)
  assert.deepEqual(await loggedIn.json(), { ok: true, redirectTo: continuePath })
  assert.ok(responseCookie(loggedIn, sessionCookieName))
  assert.equal(responseCookie(loggedIn, 'user_center_profile'), undefined)
  const rows = await db.query(
    `SELECT email, password_hash, nick_name, avatar_url, bio, website_url FROM "${schema}".users WHERE email = $1`,
    [email],
  )
  assert.equal(rows.rowCount, 1)
  const record = rows.rows[0]
  assert.equal(record.email, email)
  assert.equal(record.nick_name, nickname)
  assert.notEqual(record.password_hash, 'new-password')
  assert.deepEqual([record.avatar_url, record.bio, record.website_url], [null, existingBio, null])
  assert.deepEqual(await tables(), initialTables)
  assert.equal((await post('login', { email, password })).status, 401)
  assert.equal((await post('login', { email, password: 'new-password' })).status, 200)

  const otherLogin = await post('login', { email: otherEmail, password })
  const otherSessionCookie = responseCookie(otherLogin, sessionCookieName)
  assert.ok(otherSessionCookie)
  const otherSession = cookiePair(otherSessionCookie)
  assert.deepEqual(await (await post('login', loginRequest, otherSession)).json(), {
    ok: true,
    redirectTo: continueWithReturnTo,
  })
  await t.test('opens and saves only the signed-in user’s own profile', async () => {
    const profilePath = '/user-center/profile'
    const original = await get(`${profilePath}?userId=${userId}`, otherSession)
    assert.equal(original.status, 200)
    assert.equal(original.headers.get('cache-control'), 'no-store')
    const originalHtml = await original.text()
    assert.match(originalHtml, /<h1\b[^>]*>个人信息<\/h1>/u)
    assert.match(originalHtml, /<input\b(?=[^>]*name="nick_name")[^>]*value="另一位用户"/u)
    assert.ok(!originalHtml.includes(nickname))
    assert.ok(!originalHtml.includes('通行密钥'))
    assert.ok(originalHtml.includes(otherEmail))
    assert.match(originalHtml, /id="home-navigation"/u)
    assert.doesNotMatch(originalHtml, /data-slot="(?:sidebar|form-page-header)"/u)

    const {
      rows: [otherUser],
    } = await db.query(`SELECT id FROM "${schema}".users WHERE email = $1`, [otherEmail])
    const otherUserId: string = otherUser.id
    assert.equal((await getUserProfile(userQueries, { userId: otherUserId }))?.nick_name, '另一位用户')
    const updates = {
      expectedUserId: otherUserId,
      nick_name: '修改后的昵称',
      avatar_url: 'https://example.com/avatar.png',
      bio: '更新后的简介',
      website_url: 'https://example.com/',
    }
    assert.equal((await post('profile', updates)).status, 401)
    assert.equal((await post('profile', { ...updates, userId }, otherSession)).status, 400)
    assert.equal((await post('profile', { ...updates, level: 2 }, otherSession)).status, 400)
    assert.equal((await post('profile', { ...updates, expectedUserId: userId }, otherSession)).status, 409)
    assert.equal((await post('profile', { ...updates, loginChallenge }, otherSession)).status, 400)
    const crossSite = await fetch(`${origin}/-${profilePath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: otherSession, 'sec-fetch-site': 'same-site' },
      body: JSON.stringify(updates),
    })
    assert.equal(crossSite.status, 403)
    assert.equal((await getUserProfile(userQueries, { userId: otherUserId }))?.nick_name, '另一位用户')

    const saved = await post('profile', updates, otherSession)
    assert.equal(saved.status, 200)
    assert.deepEqual(await saved.json(), { ok: true })
    assert.deepEqual(await getUserProfile(userQueries, { userId: otherUserId }), {
      userId: otherUserId,
      nick_name: updates.nick_name,
      avatar_url: updates.avatar_url,
      bio: updates.bio,
      website_url: updates.website_url,
      level: 0,
    })
    const page = await get(profilePath, otherSession)
    const pageHtml = await page.text()
    assert.match(pageHtml, /<input\b(?=[^>]*name="avatar_url")[^>]*value="https:\/\/example.com\/avatar.png"/u)
    assert.match(pageHtml, /<textarea\b[^>]*name="bio"[^>]*>更新后的简介<\/textarea>/u)

    const cleared = await post('profile', { ...updates, avatar_url: '', bio: '', website_url: '' }, otherSession)
    assert.equal(cleared.status, 200)
    assert.deepEqual(await getUserProfile(userQueries, { userId: otherUserId }), {
      userId: otherUserId,
      nick_name: updates.nick_name,
      avatar_url: null,
      bio: null,
      website_url: null,
      level: 0,
    })
    assert.equal((await getUserProfile(userQueries, { userId }))?.nick_name, nickname)
  })
  await t.test('super administrators can assign levels and revoke sessions by disabling an account', async t => {
    const {
      rows: [target],
    } = await db.query<{ id: string }>(`SELECT id FROM "${schema}".users WHERE email = $1`, [otherEmail])
    const changeLevel = (id: string, level: number, cookie: string) =>
      fetch(`${origin}/-/user-center/users/level`, {
        method: 'PATCH',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ userId: id, level }),
      })
    assert.equal((await changeLevel(target.id, 2, session)).status, 400)
    assert.equal((await changeLevel(userId, 1, session)).status, 403)
    await db.query(`UPDATE "${schema}".users SET level=2 WHERE id=$1`, [target.id])
    assert.equal((await changeLevel(target.id, 0, session)).status, 403)
    assert.equal(await getUserLevel(userQueries, target.id), 2)
    await db.query(`UPDATE "${schema}".users SET level=0 WHERE id=$1`, [target.id])
    assert.equal((await changeLevel(target.id, 1, session)).status, 200)
    assert.equal(await getUserLevel(userQueries, target.id), 1)
    assert.equal((await changeLevel(userId, 0, otherSession)).status, 403)
    assert.equal((await get(usersListPath, otherSession)).status, 403)
    assert.equal((await changeLevel(target.id, 0, session)).status, 200)
    assert.equal(await getUserLevel(userQueries, target.id), 0)
    const endpoint = '/-/user-center/users/forbidden'
    const pagePath = '/user-center/login-forbidden'
    const disable = { userId: target.id, forbidden: true }
    const change = (body: object, cookie?: string, site?: string) =>
      fetch(origin + endpoint, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          ...(cookie && { cookie }),
          ...(site && { 'sec-fetch-site': site }),
        },
        body: JSON.stringify(body),
      })

    assert.equal((await change(disable)).status, 401)
    assert.equal((await change(disable, otherSession)).status, 403)
    assert.equal((await change({ ...disable, userId }, session)).status, 403)
    assert.equal((await change({ ...disable, actorId: userId }, session)).status, 400)
    assert.equal((await change(disable, session, 'same-site')).status, 403)
    assert.equal((await get(continueWithReturnTo, otherSession)).status, 200)

    const disabled = await change(disable, session)
    assert.equal(disabled.status, 200)
    assert.deepEqual(await disabled.json(), { ok: true, forbidden: true })
    const oldSession = await get(continueWithReturnTo, otherSession)
    assert.equal(oldSession.status, 302)
    assert.equal(oldSession.headers.get('location'), authStartWithReturnTo)
    assert.equal((await get(continueWithReturnTo, session)).status, 200)

    assert.equal((await post('login', { email: otherEmail, password: 'wrong-password' })).status, 401)
    const blocked = await post('login', { email: otherEmail, password })
    assert.equal(blocked.status, 403)
    assert.deepEqual(await blocked.json(), { error: '账号已禁用', code: 'ACCOUNT_FORBIDDEN' })
    assert.equal(responseCookie(blocked, sessionCookieName), undefined)
    assert.equal(responseCookie(blocked, 'user_center_profile'), undefined)
    const error = await get(pagePath)
    assert.equal(error.status, 403)
    assert.match(await error.text(), /<h1\b[^>]*>账号已禁用<\/h1>/u)

    const restored = await change({ ...disable, forbidden: false }, session)
    assert.equal(restored.status, 200)
    assert.deepEqual(await restored.json(), { ok: true, forbidden: false })
    assert.equal((await get(continueWithReturnTo, otherSession)).status, 302)
    const fresh = await post('login', { email: otherEmail, password })
    assert.equal(fresh.status, 200)
    assert.ok(responseCookie(fresh, sessionCookieName))

    await t.test(
      'account cards confirm changes, roll back failures and keep the current account protected',
      async probe => {
        const browser = await launchChrome(probe)
        if (!browser) return
        const page = await browser.newPage({ viewport: { width: 1920, height: 900 }, reducedMotion: 'reduce' })
        page.setDefaultTimeout(6000)
        const errors: string[] = []
        page.on('pageerror', error => errors.push(error.message))
        await page.setExtraHTTPHeaders({ cookie: session })
        const writes: unknown[] = []
        page.on('request', request => {
          if (request.url() === origin + endpoint) writes.push(request.postDataJSON())
        })
        await page.goto(origin + usersListPath, { waitUntil: 'networkidle' })
        const manage = (address: string) => page.getByRole('button', { name: `管理 ${address}`, exact: true })
        const dialog = page.getByRole('dialog', { name: '账号管理' })
        const member = page.getByRole('region', { name: otherEmail, exact: true })
        const checkGrid = async (columns: number) => {
          const available = await page.locator('#control-content').evaluate(element => {
            const style = getComputedStyle(element)
            return element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
          })
          const grid = await member.locator('..').evaluate(element => ({
            width: element.clientWidth,
            columns: getComputedStyle(element).gridTemplateColumns.split(' ').length,
          }))
          assert.deepEqual(grid, { width: available, columns })
        }
        for (const [width, columns] of [
          [1024, 2],
          [1440, 3],
          [1536, 4],
          [1920, 5],
          [2560, 6],
          [3840, 6],
        ]) {
          await page.setViewportSize({ width, height: 900 })
          await checkGrid(columns)
        }
        const centerY = (element: Element) => {
          const box = element.getBoundingClientRect()
          return box.y + box.height / 2
        }
        assert.equal(
          await member.locator('[data-slot="avatar"]').evaluate(centerY),
          await manage(otherEmail).evaluate(centerY),
        )
        const close = async () => {
          await page.keyboard.press('Escape')
          await dialog.waitFor({ state: 'hidden' })
        }
        await manage(email).click()
        await dialog.getByText('当前账号').waitFor()
        await dialog.getByText('暂无可分配的权限。').waitFor()
        assert.equal(await dialog.getByRole('button', { name: /禁用账号|恢复账号|设为管理员|设为普通成员/ }).count(), 0)
        await close()
        await manage(otherEmail).focus()
        await page.getByRole('tooltip', { name: '管理账号' }).last().waitFor()
        await page.keyboard.press('Enter')
        await dialog.getByTitle(otherEmail).waitFor()
        const confirm = page.getByRole('alertdialog')
        await dialog.getByRole('button', { name: '设为管理员' }).click()
        await confirm.getByText(/授权会恢复生效/u).waitFor()
        await confirm.getByRole('button', { name: '确认设为管理员' }).click()
        await dialog.getByText('管理员', { exact: true }).waitFor()
        assert.equal(await getUserLevel(userQueries, target.id), 1)
        await dialog.getByRole('button', { name: '设为普通成员' }).click()
        await confirm.getByText(/将立即失去后台访问权/u).waitFor()
        await confirm.getByRole('button', { name: '确认设为普通成员' }).click()
        await dialog.getByText('普通成员', { exact: true }).waitFor()
        assert.equal(await getUserLevel(userQueries, target.id), 0)
        const disableButton = dialog.getByRole('button', { name: '禁用账号' })
        await disableButton.click()
        await confirm.getByRole('button', { name: '取消' }).click()
        await confirm.waitFor({ state: 'hidden' })
        assert.deepEqual(writes, [])

        await page.route(
          origin + endpoint,
          route => route.fulfill({ status: 403, json: { error: '没有管理权限。' } }),
          {
            times: 1,
          },
        )
        await disableButton.click()
        await confirm.getByRole('button', { name: '确认禁用' }).click()
        await dialog.getByText('没有管理权限。').waitFor()
        await dialog.getByText('正常', { exact: true }).waitFor()
        await disableButton.click()
        await confirm.getByRole('button', { name: '确认禁用' }).click()
        await dialog.getByRole('button', { name: '恢复账号', disabled: false }).waitFor()
        await close()
        await member.getByText('已禁用').waitFor()
        assert.equal(await manage(otherEmail).evaluate(element => document.activeElement === element), true)

        await page.setViewportSize({ width: 320, height: 680 })
        await page.reload({ waitUntil: 'networkidle' })
        await member.getByText('已禁用').waitFor()
        await checkGrid(1)
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        await manage(otherEmail).click()
        await dialog.getByText('暂无可分配的权限。').waitFor()
        await dialog.evaluate(async element => {
          await Promise.all(element.getAnimations().map(animation => animation.finished))
        })
        const restoreButton = dialog.getByRole('button', { name: '恢复账号' })
        const saveButton = dialog.getByRole('button', { name: '保存权限' })
        assert.equal(
          await restoreButton.evaluate(button => Math.round(button.getBoundingClientRect().right)),
          await saveButton.evaluate(button => Math.round(button.getBoundingClientRect().right)),
        )
        const blocked = dialog.getByText('已禁用', { exact: true })
        assert.equal(await restoreButton.evaluate(centerY), await blocked.evaluate(centerY))
        await restoreButton.click()
        await confirm.getByRole('button', { name: '确认恢复' }).click()
        await dialog.getByRole('button', { name: '禁用账号', disabled: false }).waitFor()
        await close()
        await member.getByText('正常', { exact: true }).waitFor()
        assert.deepEqual(writes, [disable, disable, { ...disable, forbidden: false }])
        assert.deepEqual(errors, [])
      },
    )
  })

  await t.test(
    'registration requires a nickname and the existing login returns to a standalone profile',
    async probe => {
      const browser = await launchChrome(probe)
      if (!browser) return
      const page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
      page.setDefaultTimeout(7000)
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      const address = 'reader@example.org'
      const profileUrl = `${origin}/user-center/profile`
      await page.goto(profileUrl)
      await page.getByRole('link', { name: '注册账号' }).click()
      const nickname = page.getByLabel('昵称', { exact: true })
      await page.locator('#register-email').fill(address)
      await page.locator('#register-password').fill(password)
      await page.getByRole('button', { name: '发送验证码' }).click()
      await page.getByText('验证码已发送，请查收邮件。').waitFor()
      await page.getByLabel('邮箱验证码', { exact: true }).fill(deliveredCode())
      const register = page.getByRole('button', { name: '注册并继续' })
      await nickname.fill('   ')
      await register.click()
      await page.getByText('请填写昵称。').waitFor()
      assert.ok(await nickname.evaluate(field => field === document.activeElement))
      await nickname.fill('  读者  ')
      await register.click()
      await page.getByRole('heading', { name: '注册成功' }).waitFor()
      assert.equal(new URL(page.url()).pathname, '/user-center/register')
      await page.getByRole('link', { name: '前往登录' }).click()
      await page.locator('#login-email').fill(address)
      await page.locator('#login-password').fill(password)
      await page.getByRole('button', { name: '登录', exact: true }).click()
      await page.getByRole('link', { name: '继续', exact: true }).click()
      await page.getByRole('heading', { name: '个人信息', exact: true }).waitFor()
      assert.equal(page.url(), profileUrl)
      assert.equal(await nickname.inputValue(), '读者')
      const preview = page.getByRole('region', { name: '资料预览' })
      const account = page.getByRole('button', { name: '账户菜单' })
      const save = page.getByRole('button', { name: '保存更改' })
      await preview.locator('[data-slot="avatar-fallback"] svg').waitFor()
      await nickname.fill('  ')
      await save.click()
      assert.equal(await nickname.getAttribute('aria-invalid'), 'true')
      assert.ok(await nickname.evaluate(field => field === document.activeElement))
      await nickname.fill('新昵称')
      await preview.getByText('新昵称').waitFor()
      assert.equal(await account.textContent(), '读者')
      await page.getByRole('button', { name: '还原' }).click()
      assert.equal(await nickname.inputValue(), '读者')
      await page.getByRole('button', { name: '更换头像' }).click()
      const avatar = page.getByLabel('头像地址', { exact: true })
      assert.ok(await avatar.evaluate(field => field === document.activeElement))
      const broken = `${origin}/unavailable.png`
      await page.route(broken, route => route.fulfill({ status: 404 }))
      await avatar.fill(broken)
      await avatar.blur()
      await page.getByText('图片未能加载，暂时显示默认头像。').waitFor()
      await preview.locator('[data-slot="avatar-fallback"] svg').waitFor()
      await page.getByRole('button', { name: '清除头像' }).click()
      await nickname.fill('Evio')
      const bio = page.getByLabel('个人简介', { exact: true })
      await bio.fill('在杭州写代码，也写博客。周末喜欢带着相机，沿着钱塘江慢慢走。')
      const website = page.getByLabel('个人网站', { exact: true })
      await website.fill('javascript:alert(1)')
      await save.click()
      assert.equal(await website.getAttribute('aria-invalid'), 'true')
      assert.equal(await preview.getByRole('link').count(), 0)
      await website.fill('https://www.zlooks.cn')
      await save.click()
      await page.getByText('已保存', { exact: true }).waitFor()
      assert.equal(await account.textContent(), 'Evio')
      await page.reload({ waitUntil: 'networkidle' })
      assert.equal(await nickname.inputValue(), 'Evio')
      assert.equal(await website.inputValue(), 'https://www.zlooks.cn')
      assert.match(await bio.inputValue(), /杭州/u)
      const profileLayout = () =>
        preview.evaluate(section => ({
          columns:
            section.parentElement && getComputedStyle(section.parentElement).gridTemplateColumns.split(' ').length,
          avatar: section.querySelector('[data-slot="avatar"]')?.getBoundingClientRect().width,
        }))
      const desktop = await profileLayout()
      assert.deepEqual(desktop, { columns: 2, avatar: 96 })
      await page.goto(origin, { waitUntil: 'networkidle' })
      const documents: string[] = []
      page.on('request', request => {
        if (request.isNavigationRequest()) documents.push(request.url())
      })
      await account.click()
      await page.getByRole('menuitem', { name: '修改个人信息' }).click()
      await preview.waitFor()
      assert.equal(page.url(), profileUrl)
      assert.deepEqual(await profileLayout(), desktop)
      await page.goBack()
      await page.locator('#home-navigation a[aria-current="page"][href="/"]').waitFor()
      await page.goForward()
      await preview.waitFor()
      assert.deepEqual(await profileLayout(), desktop)
      assert.deepEqual(documents, [])
      await page.setViewportSize({ width: 375, height: 812 })
      assert.deepEqual(await profileLayout(), { columns: 1, avatar: 64 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      await page.getByRole('button', { name: '导航菜单' }).click()
      await page.getByRole('menuitem', { name: '首页' }).waitFor()
      assert.deepEqual(errors, [])
    },
  )

  assert.equal((await post('forgot-password', { email: otherEmail })).status, 200)
  const retryableReset = { ...reset, email: otherEmail, code: deliveredCode(), confirmation: reset.password }
  const storedPassword = async () => {
    const result = await db.query(`SELECT password_hash FROM "${schema}".users WHERE email = $1`, [otherEmail])
    return result.rows[0]?.password_hash
  }
  const passwordBeforeFailure = await storedPassword()
  assert.ok(passwordBeforeFailure)
  await stopAuthCenter()
  assert.equal((await post('forgot-password', retryableReset)).status, 503)
  assert.ok(
    (await storedPassword()) === passwordBeforeFailure,
    'the password must remain unchanged when revocation fails',
  )
  stopAuthCenter = await startTestAuthCenter(registry.address, cleanup)
  assert.equal((await post('forgot-password', retryableReset)).status, 200, 'the original code must support a retry')
  const revoked = await post('login', loginRequest, otherSession)
  assert.equal(revoked.status, 200)
  assert.equal((await revoked.json()).loginRequired, true)
  const revokedPage = await get(continueWithReturnTo, otherSession)
  assert.equal(revokedPage.status, 302)
  assert.equal(revokedPage.headers.get('location'), authStartWithReturnTo)
  assert.deepEqual(await (await post('login', loginRequest, session)).json(), {
    ok: true,
    redirectTo: continueWithReturnTo,
  })

  await stopAuthCenter()
  assert.deepEqual(await observer.discovery.list({ service: 'auth-center' }), [])
  assert.deepEqual(await observer.discovery.list({ service: 'user-center' }), userCenterPeers)
  assert.equal((await fetch(`${origin}/user-center/login`)).status, 200)
  await assertAuthorizationUnavailable()

  await t.test('uses the configured PostgreSQL schema when Redis stays connected', async () => {
    assert.equal((await getUserProfile(userQueries, { userId }))?.nick_name, nickname)
    await db.query(`CREATE SCHEMA "${alternateSchema}"`)
    await db.query(`CREATE TABLE "${alternateSchema}".users (LIKE "${schema}".users INCLUDING ALL)`)
    await db.query(
      `INSERT INTO "${alternateSchema}".users (id, email, password_hash, nick_name) VALUES ($1, $2, $3, $4)`,
      [userId, email, 'other-schema-fixture', '另一资料库'],
    )
    await writeFile(
      databaseConfigFile,
      JSON.stringify({ ...databaseConfig, schema: alternateSchema, synchronize: false }),
    )

    const timeout = AbortSignal.timeout(8_000)
    let switchedProfile: Awaited<ReturnType<typeof getUserProfile>>
    for (;;) {
      if (users.ctx.get('typeorm')?.driver.schema === alternateSchema && users.ctx.get('userProfileCache')) {
        try {
          switchedProfile = await getUserProfile(userQueries, { userId }, { signal: timeout })
          break
        } catch (error) {
          // Dependency reload can close the old Micro connection before the new listener is ready.
          if (!(error instanceof RpcError) || error.code !== 'UNAVAILABLE') throw error
        }
      }
      await delay(25, undefined, { signal: timeout })
    }
    assert.deepEqual(switchedProfile, { ...registeredProfile, nick_name: '另一资料库' })
  })

  await t.test('the parent and www share the session and passkeys across login and logout', async probe => {
    const browser = await launchChrome(probe)
    if (!browser) return
    await users.stop()
    // Load a fresh startup snapshot instead of racing the file watcher's debounce.
    await center.close()
    const rpId = 'example.test'
    const origins = [`https://${rpId}`, `https://www.${rpId}`]
    await writeFile(databaseConfigFile, JSON.stringify({ ...databaseConfig, synchronize: false }))
    await writeFile(accountFile, JSON.stringify({ ...accountSettings, passkey: { rpId, origins } }))
    await writeFile(join(directory, 'auth-center.config.yaml'), JSON.stringify({ web: { cookieDomain: rpId } }))
    const sharedCenter = await ConfigCenterServer.listen({ directory, registry: registry.address, host, port: 0 })
    cleanup.defer(() => sharedCenter.close())
    const sharedUsers = await createUserCenterApp(registry.address).start()
    cleanup.defer(() => sharedUsers.stop())
    assert.deepEqual(sharedUsers.ctx.userCenterSettings.passkey, { rpId, origins })
    await startTestAuthCenter(registry.address, cleanup)
    await checkSharedLogin(browser, origin, { email, password: reset.password, userId, rpId })
  })
})
