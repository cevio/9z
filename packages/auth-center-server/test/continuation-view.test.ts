import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { WebAuthorizationAdapter } from '../dist/adapters/web-authorization-adapter.js'
import { authContinueLocation } from '../dist/protocol/authorization-protocol.js'
import { AuthorizationScene } from '../dist/protocol/authorization-scene.js'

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
  const adapter = new WebAuthorizationAdapter({
    async findSession() {
      return null
    },
    async revokeSession() {
      assert.fail('Authorization check should leave the session untouched')
    },
    async execute({ data }) {
      return data
    },
  })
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
