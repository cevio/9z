import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { type AuthorizationRequest, BaseAuthorizationAdapter } from '../dist/adapters/base-authorization-adapter.js'
import { fileURLToPath } from 'node:url'
import { userCenterLoginEntry } from '@9z/user-center-shared'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { WebAuthorizationAdapter } from '../dist/adapters/web-authorization-adapter.js'
import { authContinueLocation } from '@9z/auth-center-shared'
import { AuthorizationScene } from '@9z/auth-center-shared/scene'

test('publishes the continuation view with its component stylesheet', async () => {
  const publicationFile = new URL('../dist/rsc-publication.json', import.meta.url)
  const publication: { service: string; directory: string } = JSON.parse(await readFile(publicationFile, 'utf8'))
  const directory = fileURLToPath(new URL(publication.directory, publicationFile))
  const { manifest } = await openRscArtifact(directory)
  assert.equal(publication.service, 'auth-center')
  assert.equal(manifest.moduleId, publication.service)
  assert.deepEqual(manifest.entries, ['continue'])
  assert.ok(manifest.targets.browser, 'The continuation view needs a browser entry')
  assert.ok(manifest.styles?.length, 'The continuation view needs a published stylesheet')
})

test('the configured domain determines which Web session is issued, read and cleared', async () => {
  const revoked: string[] = []
  const adapter = new WebAuthorizationAdapter(
    {
      async findSession(token) {
        return { userId: token, authTime: 1 }
      },
      async revokeSession(token) {
        revoked.push(token)
      },
      async execute({ data }) {
        return data
      },
    },
    userCenterLoginEntry.path,
    'example.test',
  )
  const response = adapter.buildResponse({ data: { returnTo: '/', session: { token: 'shared', maxAge: 604800 } } })
  assert.deepEqual(response.headers['set-cookie'], [
    '__Secure-9z_session=shared; Domain=example.test; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax',
  ])
  const request = (cookie: string) => ({ scene: AuthorizationScene.Web, headers: new Headers({ cookie }) }) as const
  const old = '__Host-9z_session=local'
  assert.equal((await adapter.check(request(old))).kind, 'login_required')
  const signedIn = request(`${old}; __Secure-9z_session=shared`)
  const result = await adapter.check(signedIn)
  assert.equal(result.kind, 'ready')
  assert.equal(result.identity.userId, 'shared')
  const logout = await adapter.logout(signedIn)
  assert.deepEqual(revoked, ['shared'])
  assert.deepEqual(logout.headers['set-cookie'], [
    '__Secure-9z_session=; Domain=example.test; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax',
  ])
})

test('validates the encoded return target before starting a Web authorization flow', async () => {
  const services = {
    async findSession() {
      return null
    },
    async revokeSession() {
      assert.fail('Authorization check should leave the session untouched')
    },
    async execute({ data }: { data: { returnTo: string } }) {
      return data
    },
  }
  const adapter = new WebAuthorizationAdapter(services, userCenterLoginEntry.path)
  const check = (returnTo: string) =>
    adapter.check({ scene: AuthorizationScene.Web, headers: new Headers(), params: { returnTo } })

  for (const returnTo of [
    '/user-center/login',
    '/auth-center/start?scene=web',
    '/auth-center/continue/',
    '/~',
    '/~/',
    '/~/blog/posts?tag=auth',
    '/%2e/~/blog/posts',
  ]) {
    assert.equal((await check(returnTo)).params.returnTo, '/', returnTo)
  }
  const destination = '/blog/posts?tag=auth'
  assert.equal((await check(destination)).params.returnTo, destination)
  assert.equal((await check('/~editor/posts')).params.returnTo, '/~editor/posts')
  const logout = (returnTo: string) =>
    adapter.logout({ scene: AuthorizationScene.Web, headers: new Headers(), params: { returnTo } })
  const logoutTarget = '/auth-center/start?scene=web'
  assert.equal((await logout(logoutTarget)).body.redirectTo, logoutTarget)
  assert.equal((await logout('/~/auth-center/start?scene=web')).body.redirectTo, '/')

  await assert.rejects(check(`/搜索?q=${'文'.repeat(235)}`), { status: 400 })

  const text = '文'.repeat(222)
  const fragment = `页${'x'.repeat(18)}`
  const canonical = `/${encodeURIComponent('搜索')}?q=${encodeURIComponent(text)}#${encodeURIComponent(fragment)}`
  assert.equal(canonical.length, 2048)
  const first = await check(`/搜索?q=${text}#${fragment}`)
  assert.equal(first.params.returnTo, canonical)
  const resumed = new URL(authContinueLocation(first.params.returnTo), 'https://fixture.invalid').searchParams.get(
    'returnTo',
  )
  assert.ok(resumed)
  assert.deepEqual(await check(resumed), first)
})

test('Web anti-loop policy uses the login page supplied by application assembly', async () => {
  const adapter = new WebAuthorizationAdapter(
    {
      async findSession() {
        return null
      },
      async revokeSession() {},
      async execute({ data }) {
        return data
      },
    },
    '/accounts/sign-in',
  )
  const check = (returnTo: string) =>
    adapter.check({ scene: AuthorizationScene.Web, headers: new Headers(), params: { returnTo } })
  assert.equal((await check('/accounts/sign-in?reason=expired')).params.returnTo, '/')
  assert.equal((await check('/user-center/login')).params.returnTo, '/user-center/login')
})

test('the base adapter preserves the response fields supplied by a scene', async () => {
  const logoutSteps: string[] = []
  const logoutFailure = new Error('Fixture could not revoke its session')
  class AppAdapter extends BaseAuthorizationAdapter<
    string,
    string,
    'fixture',
    string,
    undefined,
    string,
    string,
    { approval: string } | { signedOut: boolean },
    { session: string | null },
    boolean
  > {
    protected async checkState() {
      return 'request'
    }

    protected checkReturn(params: string) {
      return { kind: 'login_required' as const, params }
    }

    protected applyInput(params: string) {
      return params
    }

    protected applyReturn(_params: string, result: string) {
      return result
    }

    protected responseReturn(approval: string) {
      return { status: 201, approval }
    }

    protected logoutInput({ headers }: AuthorizationRequest<'fixture'>) {
      logoutSteps.push('input')
      return { session: headers.get('x-fixture-session') }
    }

    protected logoutReturn(signedOut: boolean) {
      logoutSteps.push('response')
      return { headers: { 'x-fixture-response': ['logout'] }, signedOut }
    }
  }

  const adapter = new AppAdapter(
    async request => `${request}-approved`,
    async ({ session }) => {
      logoutSteps.push(`revoke:${session}`)
      if (session === 'unavailable') throw logoutFailure
      return session === 'session-1'
    },
  )
  const checked = await adapter.check({ scene: 'fixture', headers: new Headers() })
  const applied = await adapter.applyAuthorization(checked.params, undefined)
  assert.deepEqual(adapter.buildResponse(applied), {
    status: 201,
    headers: { 'cache-control': ['no-store'] },
    approval: 'request-approved',
  })
  const logout = (session: string) =>
    adapter.logout({ scene: 'fixture', headers: new Headers({ 'x-fixture-session': session }) })
  assert.deepEqual(await logout('session-1'), {
    status: 200,
    headers: { 'cache-control': ['no-store'], 'x-fixture-response': ['logout'] },
    signedOut: true,
  })
  assert.deepEqual(logoutSteps, ['input', 'revoke:session-1', 'response'])
  await assert.rejects(logout('unavailable'), error => error === logoutFailure)
  assert.deepEqual(logoutSteps.slice(3), ['input', 'revoke:unavailable'])
})
