import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { BaseAuthorizationAdapter } from '../dist/adapters/base-authorization-adapter.js'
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

  for (const returnTo of ['/~/user-center/login', '/~/auth-center/start?scene=web', '/~/auth-center/continue/']) {
    assert.equal((await check(returnTo)).params.returnTo, '/', returnTo)
  }
  const destination = '/~/blog/posts?tag=auth'
  assert.equal((await check(destination)).params.returnTo, destination)
  const logoutTarget = '/~/auth-center/start?scene=web'
  const logout = await adapter.logout({
    scene: AuthorizationScene.Web,
    headers: new Headers(),
    params: { returnTo: logoutTarget },
  })
  assert.equal(logout.body.redirectTo, logoutTarget)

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
  assert.equal((await check('/~/accounts/sign-in?reason=expired')).params.returnTo, '/')
  assert.equal((await check('/user-center/login')).params.returnTo, '/user-center/login')
})

test('the base adapter preserves the response fields supplied by a scene', async () => {
  class AppAdapter extends BaseAuthorizationAdapter<
    string,
    string,
    'fixture',
    string,
    undefined,
    string,
    string,
    { approval: string }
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
  }

  const adapter = new AppAdapter(async request => `${request}-approved`)
  const checked = await adapter.check({ scene: 'fixture', headers: new Headers() })
  const applied = await adapter.applyAuthorization(checked.params, undefined)
  assert.deepEqual(adapter.buildResponse(applied), {
    status: 201,
    headers: { 'cache-control': ['no-store'] },
    approval: 'request-approved',
  })
})
