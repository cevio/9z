import assert from 'node:assert/strict'
import { requestAuthorization } from '@9z/auth-center-shared'
import { AuthorizationScene } from '@9z/auth-center-shared/scene'
import type { MicroClient } from '@ainess/micro'
import type { Browser } from 'playwright-core'

export async function checkPasskeys(
  browser: Browser,
  micro: MicroClient,
  origin: string,
  {
    email,
    password,
    userId,
    otherId,
    otherCookie,
    setForbidden,
  }: {
    email: string
    password: string
    userId: string
    otherId: string
    otherCookie: string
    setForbidden: (forbidden: boolean) => Promise<void>
  },
) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'America/Los_Angeles' })
  page.setDefaultTimeout(6500)
  const errors: string[] = []
  let listRequests = 0
  page.on('request', request => {
    if (request.url().endsWith('/-/user-center/passkeys/list')) listRequests++
  })
  page.on('console', event => {
    if (event.type() === 'error' && /hydrat|Minified React error/iu.test(event.text())) errors.push(event.text())
  })
  page.on('pageerror', e => errors.push(e.message))
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  async function authenticator() {
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    })
    return authenticatorId
  }
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const keys = page.getByRole('tab', { name: '通行密钥' })
  const profile = `${origin}/user-center/profile`
  const endpoint = `${origin}/-/user-center/passkeys/`
  const navigationType = 'application/vnd.ainess.rsc-navigation.v1'
  async function readProfile(cookie: string, accept = 'text/html') {
    const response = await fetch(profile, { headers: { cookie, accept }, redirect: 'manual' })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type')?.split(';')[0], accept)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    return response.text()
  }
  const emptyHTML = await readProfile(otherCookie)
  const ssr = emptyHTML.split('</main>', 1)[0]
  assert.ok(ssr.includes('基本资料</button>'))
  assert.ok(ssr.includes('通行密钥</button>'))
  assert.ok(ssr.includes('尚未添加通行密钥'))
  assert.ok(ssr.includes('添加密钥</button>'))
  const loginPage = await page.goto(profile)
  assert.ok((await loginPage?.text())?.includes('使用通行密钥登录</button>'))
  await page.locator('#login-email').fill(email)
  await page.locator('#login-password').fill(password)
  await button('登录').click()
  await page.getByRole('link', { name: '继续', exact: true }).click()
  const nickname = page.locator('input[name=nick_name]')
  await nickname.waitFor()
  assert.equal(await button('添加密钥').count(), 0)
  assert.equal(await page.getByText('尚未添加通行密钥').count(), 1)
  await nickname.fill('未保存的昵称')
  await keys.click()
  await page.getByRole('tab', { name: '基本资料' }).click()
  assert.equal(await nickname.inputValue(), '未保存的昵称')
  await keys.click()
  await page.getByText('尚未添加通行密钥').waitFor()
  const first = await authenticator()
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId: first, enabled: false })
  const options = page.waitForResponse(`${endpoint}register`)
  await button('添加密钥').click()
  assert.equal((await options).status(), 200)
  assert.equal(await button('添加密钥').isDisabled(), true)
  await page.getByRole('tab', { name: '基本资料' }).click()
  await keys.click()
  await page.getByText('尚未添加通行密钥').waitFor()
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId: first, enabled: true })
  async function add() {
    const result = page.waitForResponse(
      response =>
        response.url() === `${endpoint}register` &&
        response.status() !== 403 &&
        !!response.request().postDataJSON().response,
    )
    await button('添加密钥').click()
    await page.getByLabel('当前密码', { exact: true }).fill(password)
    await button('验证并继续').click()
    const saved = await result
    assert.equal(saved.status(), 200, await saved.text())
    return { body: saved.request().postDataJSON(), key: (await saved.json()).key }
  }
  // Simulate the five-minute window expiring while the device creates the credential.
  const register = `${endpoint}register`
  let issuedCredential: string | undefined
  await page.route(register, async route => {
    const response = route.request().postDataJSON().response
    if (!response || issuedCredential) return route.continue()
    issuedCredential = response.id
    await route.fulfill({ status: 403, json: { code: 'PASSKEY_VERIFICATION_REQUIRED', error: '请先验证身份。' } })
  })
  const { body: bound, key } = await add()
  await page.unroute(register)
  assert.equal(bound.response.id, issuedCredential, 'verification must resume the original registration')
  const session = (await page.context().cookies()).find(c => c.name === '__Host-9z_session')
  assert.ok(session)
  const cookie = `${session.name}=${session.value}`
  async function staleSession() {
    const start = await requestAuthorization(micro, 'check', {
      scene: AuthorizationScene.Web,
      cookie: '',
      params: { returnTo: '/' },
    })
    assert.ok(start.ok && start.value.kind === 'login_required')
    const epoch = await requestAuthorization(micro, 'readEpoch', { userId })
    assert.ok(epoch.ok)
    const issued = await requestAuthorization(micro, 'apply', {
      flow: start.value.flow,
      identity: { userId, authTime: Date.now() - 301000, credentialEpoch: epoch.value },
    })
    assert.ok(issued.ok)
    const token = issued.value.headers['set-cookie'].find(pair => pair.startsWith('__Host-9z_session='))
    assert.ok(token)
    return token.split(';', 1)[0]
  }
  const expectedUserId = userId
  const post = (name: string, body: object, token = cookie, source = origin) =>
    fetch(endpoint + name, {
      method: 'POST',
      headers: { cookie: token, 'sec-fetch-site': 'same-origin', origin: source, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  assert.equal((await post('register', bound)).status, 400)
  assert.equal((await post('register', { expectedUserId }, '')).status, 401)
  assert.equal((await post('register', { expectedUserId }, cookie, 'https://other.example')).status, 403)
  assert.equal((await post('register', { expectedUserId }, otherCookie)).status, 409)
  assert.equal((await post('list', { expectedUserId })).status, 404)
  const firstFlight = await readProfile(cookie, navigationType)
  assert.ok(firstFlight.includes(key.id))
  assert.ok(!firstFlight.includes(bound.response.id))
  assert.ok(!firstFlight.includes('public_key') && !firstFlight.includes('credential_id'))
  const otherFlight = await readProfile(otherCookie, navigationType)
  assert.ok(!otherFlight.includes(key.id))
  assert.ok(otherFlight.includes('"passkeys":[]'))
  assert.equal((await post('remove', { expectedUserId: otherId, id: key.id }, otherCookie)).status, 404)
  assert.equal((await post('rename', { expectedUserId, id: key.id, name: '  ' })).status, 400)
  await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: first })
  await authenticator()
  const old = await staleSession()
  const denied = await post('register', { expectedUserId }, old)
  assert.equal(denied.status, 403)
  assert.equal((await denied.json()).code, 'PASSKEY_VERIFICATION_REQUIRED')
  assert.equal((await post('verify', { expectedUserId, password: 'invalid' }, old)).status, 401)
  assert.equal((await post('remove', { expectedUserId, id: key.id }, old)).status, 403)
  await page.context().addCookies([{ ...session, value: old.slice(session.name.length + 1) }])
  let crossSessionStatus: number | undefined
  await page.route(register, async route => {
    const request = route.request().postDataJSON()
    if (request.response) crossSessionStatus = (await post('register', request)).status
    await route.continue()
  })
  await add()
  await page.unroute(register)
  assert.equal(crossSessionStatus, 400)
  assert.equal((await post('register', { expectedUserId }, old)).status, 200)
  await page
    .getByRole('button', { name: /^管理 / })
    .nth(1)
    .waitFor()
  await page
    .getByRole('button', { name: /^管理 / })
    .first()
    .click()
  await page.getByRole('menuitem', { name: '重命名' }).click()
  const input = page.getByLabel('密钥名称')
  await input.fill('第二把密钥')
  await input.press('Enter')
  await button('管理 第二把密钥').waitFor()
  await page.getByRole('tab', { name: '基本资料' }).click()
  await keys.click()
  await button('重命名 第二把密钥').dblclick()
  await input.fill('   ')
  await input.press('Enter')
  await page.getByText('请输入密钥名称。').waitFor()
  await input.press('Escape')
  assert.ok(await button('管理 第二把密钥').isVisible())
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  const updated = (await readProfile(cookie)).split('</main>', 1)[0]
  assert.ok(updated.includes('第二把密钥</button>') && updated.includes(key.name))
  assert.ok(!updated.includes(bound.response.id))
  assert.ok((await readProfile(cookie, navigationType)).includes('第二把密钥'))
  // Keep React's inline stream reveal, but prevent the app from hydrating either page.
  const beforeHydration = await browser.newPage()
  beforeHydration.setDefaultTimeout(5000)
  let blockedScripts = 0
  try {
    await beforeHydration.route('**/*', route => {
      if (route.request().resourceType() !== 'script') return route.continue()
      blockedScripts++
      return route.abort()
    })
    await beforeHydration.goto(`${origin}/user-center/login`)
    await beforeHydration.getByRole('button', { name: '使用通行密钥登录' }).waitFor()
    assert.ok(blockedScripts > 0)
    assert.ok(await beforeHydration.getByRole('button', { name: '登录', exact: true }).isDisabled())
    await beforeHydration.context().addCookies(await page.context().cookies(profile))
    blockedScripts = 0
    await beforeHydration.goto(profile)
    await beforeHydration.getByRole('tab', { name: '通行密钥' }).waitFor()
    assert.ok(blockedScripts > 0)
    assert.ok(await beforeHydration.locator('input[name=nick_name]').isVisible())
    const renderedName = beforeHydration.getByText('第二把密钥', { exact: true })
    assert.equal(await renderedName.count(), 1)
    assert.ok(await renderedName.isHidden())
  } finally {
    await beforeHydration.close()
  }
  assert.ok(!(await readProfile(otherCookie)).includes('第二把密钥'))
  assert.equal(listRequests, 0)
  await page.context().clearCookies()
  await page.goto(profile)
  const login = `${endpoint}login`
  await page.route(login, route => {
    const body = route.request().postDataJSON()
    if (!body.response) return route.continue()
    body.response.response.signature = 'AQID'
    return route.continue({ postData: JSON.stringify(body) })
  })
  await button('使用通行密钥登录').click()
  await page.getByText(/通行密钥验证失败/).waitFor()
  await page.unroute(login)
  assert.ok(!(await page.context().cookies()).some(c => c.name === session.name))
  await setForbidden(true)
  try {
    await button('使用通行密钥登录').click()
    await page.getByRole('heading', { name: '账号已禁用' }).waitFor()
    assert.ok(!(await page.context().cookies()).some(c => c.name === session.name))
  } finally {
    await setForbidden(false)
  }
  await page.goto(profile)
  await button('使用通行密钥登录').click()
  await page.getByRole('link', { name: '继续', exact: true }).click()
  await keys.click()
  assert.equal(page.url(), profile)
  await page.getByText(/上次使用于/).waitFor()
  const previous = (await page.context().cookies()).find(c => c.name === session.name)
  assert.ok(previous)
  const secondOld = await staleSession()
  assert.equal((await post('register', { expectedUserId }, secondOld)).status, 403)
  await page.context().addCookies([{ ...session, value: secondOld.slice(session.name.length + 1) }])
  await button('管理 第二把密钥').click()
  await page.getByRole('menuitem', { name: '移除' }).click()
  await button('取消').click()
  await button('管理 第二把密钥').click()
  await page.getByRole('menuitem', { name: '移除' }).click()
  await button('确认移除').click()
  await button('使用通行密钥验证').click()
  await page.getByText('第二把密钥', { exact: true }).waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: /^管理 / }).waitFor()
  assert.equal((await page.request.get(profile, { maxRedirects: 0 })).status(), 200)
  assert.ok(!(await readProfile(cookie, navigationType)).includes('第二把密钥'))
  await page.context().addCookies([previous])
  assert.equal((await page.request.get(profile, { maxRedirects: 0 })).status(), 200)
  await page.context().clearCookies()
  await page.goto(profile)
  await button('使用通行密钥登录').click()
  await page.getByText(/通行密钥验证失败/).waitFor()
  assert.ok(!(await page.context().cookies()).some(c => c.name === '__Host-9z_session'))
  assert.equal(await button('登录').isEnabled(), true)
  await page.locator('#login-email').fill(email)
  await page.locator('#login-password').fill(password)
  await button('登录').click()
  await page.getByRole('link', { name: '继续', exact: true }).click()
  await keys.waitFor()
  assert.equal(page.url(), profile)
  assert.equal(listRequests, 0)
  assert.deepEqual(errors, [])
}
