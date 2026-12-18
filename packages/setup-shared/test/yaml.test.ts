import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { parse } from 'yaml'
import { prepareYaml } from '@9z/setup-shared'
import { setupWorkspace } from '@9z/setup-shared/testing'

test('prepareYaml preserves comments, skips equal documents and leaves writes to the caller', async t => {
  const { root, path, configs } = await setupWorkspace(t, import.meta.url)
  const originalEnv = process.env.HOME
  process.env.HOME = root
  t.after(() => {
    if (originalEnv === undefined) delete process.env.HOME
    else process.env.HOME = originalEnv
  })
  await mkdir(configs, { recursive: true })
  const original = '# header\nfirst: 1\nextra: keep # note\n'
  await writeFile(path('fixture'), original)
  assert.equal(
    await prepareYaml('fixture', async doc => {
      doc.set('first', 1)
      return []
    }),
    undefined,
  )
  const change = await prepareYaml('fixture', async doc => {
    doc.delete('first')
    doc.setIn(['nested', 'key'], 42)
    return [['key', '—', '42']]
  })
  assert.ok(change)
  assert.equal(change.path, path('fixture'))
  assert.deepEqual(change.rows, [['key', '—', '42']])
  assert.match(change.content, /# header/u)
  assert.match(change.content, /# note/u)
  assert.deepEqual(parse(change.content), { extra: 'keep', nested: { key: 42 } })
  assert.equal(await readFile(change.path, 'utf8'), original)
  await assert.rejects(
    prepareYaml('../outside', async () => []),
    /namespace/u,
  )
})
