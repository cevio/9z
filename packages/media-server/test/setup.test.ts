import assert from 'node:assert/strict'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { testSetupInit, setupWorkspace, save } from '@9z/setup-shared/testing'

test('media setup validates absolute paths and never creates or migrates storage', async t => {
  const { root, setup, readYaml, path } = await setupWorkspace(t, import.meta.url)
  const file = path('media')
  const target = join(root, 'private storage')
  await setup([['媒体存储目录', 'relative'], ['绝对路径', `\x15${target}`], save], ['--init'])
  assert.deepEqual(await readYaml('media'), { storageRoot: target })
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  await assert.rejects(stat(target), { code: 'ENOENT' })
  assert.match(await setup([['媒体存储目录', '']]), /没有变化/u)
  const original = '# comment\nstorageRoot: /data/media\nother: keep\n'
  await writeFile(file, original)
  const output = await setup([
    ['媒体存储目录', target],
    ['确认保存', 'n'],
  ])
  assert.match(output, /绑定/u)
  assert.match(output, /原值.*新值/u)
  assert.match(output, /媒体存储目录.*\/data\/media/u)
  assert.equal(await readFile(file, 'utf8'), original)
  await setup([['媒体存储目录', target], save])
  assert.deepEqual(await readYaml('media'), { storageRoot: target, other: 'keep' })
  assert.match(await readFile(file, 'utf8'), /# comment/u)
})

testSetupInit(import.meta.url, 'media')

test('declining the initial save signals the parent to stop and leaves no file', async t => {
  const { setup, path } = await setupWorkspace(t, import.meta.url)
  await setup(
    [
      ['媒体存储目录', '/data/media'],
      ['确认保存', 'n'],
    ],
    ['--init'],
    130,
  )
  await assert.rejects(stat(path('media')), { code: 'ENOENT' })
})
