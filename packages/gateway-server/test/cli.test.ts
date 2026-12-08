import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('Gateway bin defaults to the home registry env file', async t => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.bin?.['gateway-server'], './dist/cli.js')

  const home = await mkdtemp(join(tmpdir(), '9z-gateway-cli-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const registryDirectory = join(home, '.registry')
  await mkdir(registryDirectory)
  await writeFile(join(registryDirectory, '.env'), 'REGISTRY_PORT=invalid\n')
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home }
  delete env.REGISTRY_HOST
  delete env.REGISTRY_PORT
  const cli = fileURLToPath(new URL(`../${manifest.bin['gateway-server']}`, import.meta.url))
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

test('Gateway start and bin resolve an explicit env file from their invoking directories', async t => {
  const directory = await mkdtemp(join(tmpdir(), '9z-gateway-cli-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const config = join(directory, 'local.env')
  await writeFile(config, 'REGISTRY_PORT=invalid\n')
  const workspace = fileURLToPath(new URL('../../../', import.meta.url))
  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
  const env = { ...process.env }
  delete env.REGISTRY_HOST
  delete env.REGISTRY_PORT

  const start = spawnSync(
    'pnpm',
    ['--filter', '@9z/gateway-server', 'start', '--env-file', relative(workspace, config)],
    {
      cwd: workspace,
      encoding: 'utf8',
      env,
      timeout: 10_000,
    },
  )
  const bin = spawnSync(process.execPath, ['--', cli, '--env-file', 'local.env'], {
    cwd: directory,
    encoding: 'utf8',
    env: {
      ...env,
      HOME: directory,
      INIT_CWD: join(directory, 'other'),
      npm_lifecycle_event: 'start',
      npm_package_name: 'other-package',
    },
    timeout: 10_000,
  })

  for (const result of [start, bin]) {
    assert.ifError(result.error)
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /Expected port to be an integer from 1 to 65535/u)
  }
})
