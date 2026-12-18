import assert from 'node:assert/strict'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { testSetupInit, setupWorkspace, save } from '@9z/setup-shared/testing'

test('auth setup skips host-only defaults and changes only the shared cookie domain', async t => {
  const { setup, readYaml, path } = await setupWorkspace(t, import.meta.url)
  const file = path('auth-center')
  await setup([['跨子域', '']])
  await assert.rejects(stat(file), { code: 'ENOENT' })
  await setup([['跨子域', 'y'], ['共享域名', 'https://example.org'], ['裸域名', '\x15example.org'], save])
  assert.deepEqual(await readYaml('auth-center'), { web: { cookieDomain: 'example.org' } })
  assert.match(
    await setup([
      ['跨子域', ''],
      ['共享域名', ''],
    ]),
    /没有变化/u,
  )
  await writeFile(file, 'web:\n  cookieDomain: example.org\n  other: keep # retained\n')
  await setup([['跨子域', 'n'], save])
  assert.deepEqual(await readYaml('auth-center'), { web: { other: 'keep' } })
  assert.match(await readFile(file, 'utf8'), /# retained/u)
  await assert.rejects(stat(path('gateway')), { code: 'ENOENT' })
})

testSetupInit(import.meta.url, 'auth-center')
