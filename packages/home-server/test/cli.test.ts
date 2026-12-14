import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('Home bin defaults to the home registry env file', async t => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.bin?.['home-server'], './dist/cli.js')

  const home = await mkdtemp(join(tmpdir(), '9z-home-cli-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const registryDirectory = join(home, '.registry')
  await mkdir(registryDirectory)
  await writeFile(join(registryDirectory, '.env'), 'REGISTRY_PORT=invalid\n')
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home }
  delete env.REGISTRY_HOST
  delete env.REGISTRY_PORT
  const cli = fileURLToPath(new URL(`../${manifest.bin['home-server']}`, import.meta.url))
  const result = spawnSync(process.execPath, ['--', cli], {
    cwd: home,
    encoding: 'utf8',
    env,
    timeout: 10_000,
  })

  assert.ifError(result.error)
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /Expected port to be an integer from 1 to 65535/u)
})
