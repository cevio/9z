import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createHomeApp } from '@9z/home-server'
import { createAdminApp } from '@9z/admin-server'
import { listAdminNavigation } from '@9z/admin-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { userCenter, userCenterUsersListPath } from '@9z/user-center-shared'
import { getUserAdminStatus, getUserProfile, userProfileMethod } from '@9z/user-center-shared/users'
import { ConfigCenterServer } from '@ainess/config-center-server'
import { createMicroClient } from '@ainess/micro'
import { RegistryClient, type RpcAddress } from '@ainess/registry-client'
import { RegistryServer } from '@ainess/registry-server'
import { RpcError } from '@ainess/rpc'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { createUserCenterApp } from '../dist/app.js'
import { startTestGateway } from './support/gateway.ts'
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

  const smtp = await listenSmtp()
  cleanup.defer(() => smtp.close())
  const artifactDirectory = join(directory, 'rsc')
  await mkdir(artifactDirectory)
  await symlink(new URL('../../gateway-server/node_modules/', import.meta.url), join(artifactDirectory, 'node_modules'))
  const publisher = fileURLToPath(new URL('../../rsc-shared/scripts/publish.ts', import.meta.url))
  for (const service of ['admin-server', 'auth-center-server', 'user-center-server']) {
    const publication = fileURLToPath(new URL(`../../${service}/dist/rsc-publication.json`, import.meta.url))
    const result = spawnSync(process.execPath, [publisher, publication, artifactDirectory], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.error?.message ?? result.stderr)
  }
  await writeFile(
    join(directory, 'gateway.config.yaml'),
    JSON.stringify({ http: { port: 0, uploadDirectory: join(directory, 'uploads') }, rsc: { artifactDirectory } }),
  )
  await writeFile(
    join(directory, 'redis.config.yaml'),
    clusterNodes ? `startupNodes: ${clusterNodes}\n` : `path: ${JSON.stringify(socket)}\n`,
  )
  const databaseConfigFile = join(directory, 'typeorm.config.yaml')
  const databaseConfig = { type: 'postgres', url: databaseUrl, schema, installExtensions: false, synchronize: true }
  await writeFile(databaseConfigFile, JSON.stringify(databaseConfig))
  await writeFile(
    join(directory, 'user-center.config.yaml'),
    JSON.stringify({
      verification: { secret: randomBytes(32).toString('hex') },
      smtp: { ...smtp.address, tls: 'none', from: { name: 'Example', address: 'accounts@example.com' } },
    }),
  )

  const registry = await RegistryServer.listen({ host, port: 0 })
  cleanup.defer(() => registry.close())
  const center = await ConfigCenterServer.listen({ directory, registry: registry.address, host, port: 0 })
  cleanup.defer(() => center.close())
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
  assert.deepEqual(await tables(), ['users'])
  const home = await createHomeApp(registry.address).start()
  cleanup.defer(() => home.stop())
  const initialTables = await tables()
  const admin = await createAdminApp(registry.address).start()
  cleanup.defer(() => admin.stop())
  const origin = await startTestGateway(registry.address, cleanup)

  await t.test('publishes the users menu to Admin and redirects guests who open the Admin list', async () => {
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
      revision: 2,
      entries: [
        {
          id: 'users',
          title: '用户',
          icon: 'users',
          children: [{ id: 'users-list', title: '用户列表', path: userCenterUsersListPath }],
        },
      ],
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
    assert.match(await response.text(), /"page":"login","returnTo":"\/favorites"/u)
  })

  const pages = {
    login: { title: '登录账号', inputs: ['email'], password: true },
    register: { title: '注册账号', inputs: ['email', 'code'], password: true },
    profile: { title: '完善资料', inputs: ['nick_name', 'avatar_url', 'website_url'], password: false },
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
    assert.match(html, /\bdata-slot="field-group"/u)
    assert.match(html, /\bdata-slot="field-label"/u)
    assert.match(html, /<button\b(?=[^>]*\btype="submit")(?=[^>]*\bdata-slot="button")/u)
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
      assert.match(html, /<input\b(?=[^>]*\bname="code")(?=[^>]*\bautocomplete="one-time-code")/iu)
    }
    if (path === 'profile') {
      assert.match(html, /<textarea\b(?=[^>]*\bname="bio")(?=[^>]*\bdata-slot="textarea")/u)
      const requiredFields = [
        ...html.matchAll(/<(?:input|textarea)\b(?=[^>]*\brequired="")(?=[^>]*\bname="([^"]+)")/gu),
      ]
      assert.deepEqual(
        requiredFields.map(([, name]) => name),
        ['nick_name'],
      )
    }
    if (path === 'login') {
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

  const post = async (path: string, body: object, cookie?: string, profileTag?: string) => {
    const response = await fetch(`${origin}/-/user-center/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(cookie && { cookie }),
        ...(profileTag && { 'if-match': profileTag }),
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
  for (const page of ['login', 'profile']) {
    const response = await get(`/user-center/${page}`, `${sessionCookieName}=stale`)
    assert.equal(response.status, 200)
    assert.match(await response.text(), /<form\b/u)
  }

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

  await t.test('a late registration response does not redirect after going back to login', async probe => {
    const browser = await chromium.launch({ channel: 'chrome' }).catch(error => {
      if (!error.message.includes("Chromium distribution 'chrome' is not found")) throw error
      probe.skip('Google Chrome is required for browser navigation')
    })
    if (!browser) return
    probe.after(() => browser.close())
    const page = await browser.newPage()
    const login = page.getByRole('button', { name: '登录', exact: true })
    await page.goto(origin + loginPath)
    await login.waitFor()
    await page.getByRole('link', { name: '注册账号' }).click()
    await page.locator('#register-email').fill('late@example.com')
    await page.locator('#register-password').fill('example-password')
    await page.locator('#register-code').fill('123456')

    const registration = `${origin}/-/user-center/register`
    await page.route(registration, async route => {
      await page.goBack()
      await login.waitFor()
      await route.fulfill({ json: { ok: true }, headers: { etag: `"${'a'.repeat(64)}"` } })
    })
    const response = page.waitForResponse(registration)
    await page.getByRole('button', { name: '注册并继续' }).click()
    await (await response).finished()
    await page.waitForLoadState('networkidle')
    assert.equal(page.url(), origin + loginPath)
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
  assert.deepEqual(Object.values(AuthorizationScene), ['web'])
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
  assert.ok((await post('register', { email, password, code: wrongCode(registrationCode) })).status >= 400)
  const registered = await post('register', { email, password, code: registrationCode })
  assert.equal(registered.status, 200)
  const registeredUser = await db.query<{ id: string; is_admin: boolean }>(
    `SELECT id, is_admin FROM "${schema}".users WHERE email = $1`,
    [email],
  )
  assert.equal(registeredUser.rows[0]?.is_admin, false)
  const { id: userId } = registeredUser.rows[0]
  const emptyProfile = {
    userId,
    nick_name: null,
    avatar_url: null,
    bio: null,
    website_url: null,
    is_admin: false,
  }
  await t.test('serves cached profiles and current admin permissions only through Micro', async () => {
    const missingUser = { userId: randomUUID() }
    assert.equal(await getUserProfile(userQueries, missingUser), null)
    assert.equal(await getUserAdminStatus(userQueries, missingUser.userId), false)
    assert.deepEqual(await getUserProfile(userQueries, { userId: userId.toUpperCase() }), emptyProfile)
    await db.query(`UPDATE "${schema}".users SET bio = $1, is_admin = true WHERE id = $2`, [
      'Only in PostgreSQL',
      userId,
    ])
    assert.deepEqual(await getUserProfile(userQueries, { userId }), emptyProfile)
    assert.equal(await getUserAdminStatus(userQueries, userId), true)
    await assert.rejects(userQueries.request(userCenter, userProfileMethod, Buffer.from('{"userId":"invalid"}')), {
      code: 'INVALID_ARGUMENT',
    })
    for (const operation of ['profile', 'admin-status']) {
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
  assert.equal(responseCookie(registered, sessionCookieName), undefined)
  const received = registered.headers.get('set-cookie')
  assert.ok(received)
  assert.match(received, /HttpOnly/u)
  assert.match(received, /SameSite=Strict/u)
  const cookie = received.split(';', 1)[0]

  const otherEmail = `second-${schema}@example.com`
  assert.equal((await post('register', { email: otherEmail })).status, 200)
  const otherRegistration = await post('register', { email: otherEmail, password, code: deliveredCode() })
  assert.equal(otherRegistration.status, 200)
  const otherCookie = otherRegistration.headers.get('set-cookie')?.split(';', 1)[0]
  assert.ok(otherCookie)
  const originalTag = registered.headers.get('etag')
  const otherTag = otherRegistration.headers.get('etag')
  assert.ok(originalTag && otherTag)
  assert.match(originalTag, /^"[0-9a-f]{64}"$/u)
  assert.notEqual(originalTag, otherTag)
  assert.equal((await post('profile', { nick_name: '旧页面的资料' }, otherCookie, originalTag)).status, 401)
  const otherRow = await db.query(`SELECT nick_name FROM "${schema}".users WHERE email = $1`, [otherEmail])
  assert.equal(otherRow.rows[0]?.nick_name, null)

  const resumed = await post('login', { email, password })
  assert.equal(resumed.status, 200)
  const resumedLogin = await resumed.json()
  assert.equal(resumedLogin.ok, true)
  assert.equal(resumedLogin.profileRequired, true)
  assert.ok(typeof resumedLogin.loginChallenge === 'string' && resumedLogin.loginChallenge.length > 0)
  const oldGrant = responseCookie(resumed, 'user_center_profile')
  const oldTag = resumed.headers.get('etag')
  assert.ok(oldGrant && oldTag)
  const oldProfileCookie = `${cookiePair(oldGrant)}; ${loginFlowCookie(resumed, resumedLogin.loginChallenge)}`
  for (let attempt = 0; attempt < 10; attempt++) {
    assert.equal((await post('login', { email, password: 'wrong-password' })).status, 401)
  }
  assert.equal((await post('login', { email, password })).status, 429)

  const deliveries = smtp.messages.length
  const unknownReset = await post('forgot-password', { email: `unknown-${schema}@example.com` })
  assert.equal(unknownReset.status, 200)
  assert.equal(unknownReset.headers.get('retry-after'), '60')
  assert.equal(smtp.messages.length, deliveries)
  const resetMail = await post('forgot-password', { email })
  assert.equal(resetMail.status, 200)
  assert.equal(resetMail.headers.get('retry-after'), unknownReset.headers.get('retry-after'))
  assert.deepEqual(await resetMail.json(), await unknownReset.json())
  const resetCode = deliveredCode()
  const reset = { email, code: resetCode, password: 'new-password' }
  assert.equal((await post('forgot-password', { ...reset, confirmation: 'mismatch' })).status, 400)
  assert.equal((await post('forgot-password', { ...reset, confirmation: 'new-password' })).status, 200)
  const staleProfile = await post(
    'profile',
    { nick_name: '旧凭证', loginChallenge: resumedLogin.loginChallenge },
    oldProfileCookie,
    oldTag,
  )
  assert.equal(staleProfile.status, 409)
  assert.equal((await staleProfile.json()).code, 'login_expired')

  const loginInput = { email, password: 'new-password', loginChallenge: flow.loginChallenge }
  const invalidFlow = await post('login', loginInput, otherFlow.flowCookie)
  assert.ok(invalidFlow.status >= 400 && invalidFlow.status < 500)
  assert.equal(responseCookie(invalidFlow, sessionCookieName), undefined)
  const incorrectPassword = await post('login', { ...loginInput, password }, flow.flowCookie)
  assert.equal(incorrectPassword.status, 401)
  assert.equal(responseCookie(incorrectPassword, sessionCookieName), undefined)

  const recovered = await post('login', loginInput, flow.flowCookie)
  assert.equal(recovered.status, 200)
  assert.deepEqual(await recovered.json(), { ok: true, profileRequired: true, loginChallenge: flow.loginChallenge })
  assert.equal(responseCookie(recovered, sessionCookieName), undefined)
  const profileGrant = responseCookie(recovered, 'user_center_profile')
  const activeTag = recovered.headers.get('etag')
  assert.ok(profileGrant && activeTag)
  const activeCookie = cookiePair(profileGrant)
  assert.match(profileGrant, /; Path=\/-\/user-center\/profile(?:;|$)/u)
  assert.equal(recovered.headers.getSetCookie().filter(cookie => cookie.startsWith('user_center_profile=')).length, 1)
  assert.equal((await post('profile', { nick_name: '缺少流程标记' }, activeCookie)).status, 401)
  assert.equal((await post('profile', { nick_name: ' ' }, activeCookie, activeTag)).status, 400)
  const profileInput = { nick_name: '示例用户', bio: '公开简介', loginChallenge: flow.loginChallenge }
  const wrongProfileFlow = await post('profile', profileInput, `${activeCookie}; ${otherFlow.flowCookie}`, activeTag)
  assert.ok(wrongProfileFlow.status >= 400 && wrongProfileFlow.status < 500)
  assert.equal(responseCookie(wrongProfileFlow, sessionCookieName), undefined)
  const profileWithFlow = `${activeCookie}; ${flow.flowCookie}`
  const attemptedRoleEdit = await post('profile', { ...profileInput, is_admin: false }, profileWithFlow, activeTag)
  assert.equal(attemptedRoleEdit.status, 400)
  const completedProfile = await post('profile', profileInput, profileWithFlow, activeTag)
  assert.equal(completedProfile.status, 200)
  assert.deepEqual(await completedProfile.json(), { ok: true, redirectTo: continueWithReturnTo })
  assert.equal(await getUserAdminStatus(userQueries, userId), true)
  await db.query(`UPDATE "${schema}".users SET bio = $1, is_admin = false WHERE id = $2`, [
    'Changed outside User Center',
    userId,
  ])
  try {
    assert.deepEqual(await getUserProfile(userQueries, { userId: userId.toUpperCase() }), {
      ...emptyProfile,
      nick_name: profileInput.nick_name,
      bio: profileInput.bio,
      is_admin: true,
    })
    assert.equal(await getUserAdminStatus(userQueries, userId), false)
  } finally {
    await db.query(`UPDATE "${schema}".users SET bio = $1, is_admin = true WHERE id = $2`, [profileInput.bio, userId])
  }
  // A late save response must not erase a newer profile grant placed by another tab.
  assert.equal(responseCookie(completedProfile, 'user_center_profile'), undefined)
  const sessionCookie = responseCookie(completedProfile, sessionCookieName)
  assert.ok(sessionCookie)
  assert.match(sessionCookie, /; Path=\/(?:;|$)/u)
  assert.match(sessionCookie, /; HttpOnly(?:;|$)/u)
  assert.match(sessionCookie, /; Secure(?:;|$)/u)
  const session = cookiePair(sessionCookie)
  await t.test('serves the owned users page in the Admin shell and rechecks the current role', async () => {
    const overview = await get('/control/overview', session)
    assert.equal(overview.status, 200)
    const overviewHtml = await overview.text()
    assert.match(overviewHtml, /data-site-layout="control"/u)
    assert.ok(usersMenuIcon.test(overviewHtml), 'Admin overview shows the published icon beside 用户')
    assert.match(overviewHtml, /href="\/control\/user-center\/users\/list"/u)
    assert.doesNotMatch(overviewHtml, /href="\/user-center\/users\/list"/u)

    const list = await get(usersListPath, session)
    assert.equal(list.status, 200)
    assert.equal(list.headers.get('cache-control'), 'no-store')
    const listHtml = await list.text()
    assert.match(listHtml, /data-site-layout="control"/u)
    assert.ok(usersMenuIcon.test(listHtml), 'Admin users list shows the published icon beside 用户')
    assert.match(listHtml, /data-slot="breadcrumb-page"[^>]*>用户列表<\//u)
    assert.match(listHtml, /<a\b(?=[^>]*aria-current="page")[^>]*href="\/control\/user-center\/users\/list"[^>]*>/u)
    assert.match(listHtml, /<link\b[^>]*data-ainess-rsc-style[^>]*href="\/-\/rsc\/assets\/user-center\//u)
    assert.match(listHtml, /<table\b/u)
    assert.match(listHtml, /data-slot="table-container"/u)
    assert.match(listHtml, /data-slot="pagination"/u)
    assert.ok(listHtml.includes(email))
    assert.doesNotMatch(listHtml, /password_hash/u)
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

    await db.query(`UPDATE "${schema}".users SET is_admin = false WHERE id = $1`, [userId])
    try {
      const forbidden = await get(usersListPath, session)
      assert.equal(forbidden.status, 403)
      assert.ok(!(await forbidden.text()).includes(email))
    } finally {
      await db.query(`UPDATE "${schema}".users SET is_admin = true WHERE id = $1`, [userId])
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
  const continueLink = /<a\b[^>]*href="\/favorites"[^>]*>(.*?)<\/a>/su.exec(continueHtml)
  assert.ok(continueLink)
  assert.equal(continueLink[1].replace(/<[^>]*>/gu, '').trim(), '继续')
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
  assert.equal((await post('profile', { nick_name: '重复修改' }, cookie, originalTag)).status, 401)
  assert.equal((await post('profile', { nick_name: '重复修改' }, activeCookie, activeTag)).status, 401)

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
  // A completed-account login must replace any earlier account's profile grant, even
  // though the profile-only cookie did not accompany this login request.
  const clearedGrant = responseCookie(loggedIn, 'user_center_profile')
  assert.match(clearedGrant ?? '', /^user_center_profile=; Path=\/-\/user-center\/profile; Max-Age=0;/u)
  const rows = await db.query(
    `SELECT email, password_hash, nick_name, avatar_url, bio, website_url FROM "${schema}".users WHERE email = $1`,
    [email],
  )
  assert.equal(rows.rowCount, 1)
  const record = rows.rows[0]
  assert.equal(record.email, email)
  assert.equal(record.nick_name, profileInput.nick_name)
  assert.notEqual(record.password_hash, 'new-password')
  assert.deepEqual([record.avatar_url, record.bio, record.website_url], [null, profileInput.bio, null])
  assert.deepEqual(await tables(), initialTables)
  assert.equal((await post('login', { email, password })).status, 401)
  assert.equal((await post('login', { email, password: 'new-password' })).status, 200)

  const standaloneProfile = await post('profile', { nick_name: '另一位用户' }, otherCookie, otherTag)
  assert.equal(standaloneProfile.status, 200)
  assert.deepEqual(await standaloneProfile.json(), { ok: true })
  assert.equal(responseCookie(standaloneProfile, sessionCookieName), undefined)
  const otherLogin = await post('login', { email: otherEmail, password })
  const otherSessionCookie = responseCookie(otherLogin, sessionCookieName)
  assert.ok(otherSessionCookie)
  const otherSession = cookiePair(otherSessionCookie)
  assert.deepEqual(await (await post('login', loginRequest, otherSession)).json(), {
    ok: true,
    redirectTo: continueWithReturnTo,
  })
  await t.test('opens and saves the signed-in user’s own profile without a registration grant', async () => {
    const profilePath = '/user-center/profile'
    const original = await get(`${profilePath}?userId=${userId}`, otherSession)
    assert.equal(original.status, 200)
    assert.equal(original.headers.get('cache-control'), 'no-store')
    const originalHtml = await original.text()
    assert.match(originalHtml, /<h1\b[^>]*>修改个人信息<\/h1>/u)
    assert.match(originalHtml, /<input\b(?=[^>]*name="nick_name")[^>]*value="另一位用户"/u)
    assert.ok(!originalHtml.includes(profileInput.nick_name))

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
    assert.equal((await post('profile', { ...updates, is_admin: true }, otherSession)).status, 400)
    assert.equal((await post('profile', { ...updates, expectedUserId: userId }, otherSession)).status, 409)
    assert.equal((await post('profile', updates, otherSession, otherTag)).status, 401)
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
      is_admin: false,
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
      is_admin: false,
    })
    assert.equal((await getUserProfile(userQueries, { userId }))?.nick_name, profileInput.nick_name)
  })
  await t.test('administrators can disable and restore another account, revoking its old sessions', async t => {
    const {
      rows: [target],
    } = await db.query<{ id: string }>(`SELECT id FROM "${schema}".users WHERE email = $1`, [otherEmail])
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

    await t.test('a pending profile login stays expired after the account is restored', async () => {
      const pendingEmail = `pending-${schema}@example.com`
      assert.equal((await post('register', { email: pendingEmail })).status, 200)
      const registration = await post('register', { email: pendingEmail, password, code: deliveredCode() })
      assert.equal(registration.status, 200)
      const {
        rows: [pendingUser],
      } = await db.query<{ id: string }>(`SELECT id FROM "${schema}".users WHERE email = $1`, [pendingEmail])
      const { loginChallenge, flowCookie } = await beginWebLogin(returnTo)
      const login = await post('login', { email: pendingEmail, password, loginChallenge }, flowCookie)
      assert.equal(login.status, 200)
      assert.deepEqual(await login.json(), { ok: true, profileRequired: true, loginChallenge })
      assert.equal(responseCookie(login, sessionCookieName), undefined)
      const profileGrant = responseCookie(login, 'user_center_profile')
      const tag = login.headers.get('etag')
      assert.ok(profileGrant && tag)
      const profileCookie = `${cookiePair(profileGrant)}; ${flowCookie}`
      const input = { nick_name: '待补全用户', loginChallenge }

      for (const forbidden of [true, false]) {
        const changed = await change({ userId: pendingUser.id, forbidden }, session)
        assert.equal(changed.status, 200)
        assert.deepEqual(await changed.json(), { ok: true, forbidden })
        const expired = await post('profile', input, profileCookie, tag)
        assert.equal(expired.status, 409)
        assert.equal((await expired.json()).code, 'login_expired')
        assert.equal(responseCookie(expired, sessionCookieName), undefined)
      }
      assert.equal((await getUserProfile(userQueries, { userId: pendingUser.id }))?.nick_name, null)
    })
  })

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
    assert.equal((await getUserProfile(userQueries, { userId }))?.nick_name, profileInput.nick_name)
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
    assert.deepEqual(switchedProfile, { ...emptyProfile, nick_name: '另一资料库' })
  })
})
