import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const workspace = fileURLToPath(new URL('../../../', import.meta.url))
const packageRoot = fileURLToPath(new URL('../', import.meta.url))

test('pnpm workspace start resolves --env-file from the invoking directory', t => {
  const directory = mkdtempSync(join(workspace, '.admin-cli-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const config = join(directory, 'local.env')
  writeFileSync(config, 'REGISTRY_PORT=invalid\n')
  const envFile = `./${relative(workspace, config)}`
  const env = { ...process.env }
  delete env.REGISTRY_HOST
  delete env.REGISTRY_PORT
  const result = spawnSync('pnpm', ['--filter', '@9z/admin-server', 'start', '--env-file', envFile], {
    cwd: workspace,
    encoding: 'utf8',
    env,
    timeout: 15_000,
  })
  assert.ifError(result.error)
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /Expected port to be an integer from 1 to 65535/u)
})

test('the admin-server bin exposes Commander help', () => {
  const manifest: { bin?: Record<string, string> } = JSON.parse(
    readFileSync(resolve(packageRoot, 'package.json'), 'utf8'),
  )
  const executable = manifest.bin?.['admin-server']
  assert.equal(executable, './dist/cli.js')
  const result = spawnSync(process.execPath, ['--', resolve(packageRoot, executable), '--help'], {
    cwd: workspace,
    encoding: 'utf8',
    timeout: 15_000,
  })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /^Usage: admin-server\b/mu)
  assert.match(result.stdout, /--env-file\b/u)
})

test('the admin-server bin resolves relative env files even with an inherited workspace directory', t => {
  const directory = mkdtempSync(join(tmpdir(), '9z-admin-cli-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  writeFileSync(join(directory, 'local.env'), 'REGISTRY_PORT=invalid\n')
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: directory,
    INIT_CWD: join(directory, 'other'),
    npm_lifecycle_event: 'start',
    npm_package_name: 'other-package',
  }
  delete env.REGISTRY_HOST
  delete env.REGISTRY_PORT
  const result = spawnSync(process.execPath, ['--', resolve(packageRoot, 'dist/cli.js'), '--env-file', 'local.env'], {
    cwd: directory,
    encoding: 'utf8',
    env,
    timeout: 10_000,
  })
  assert.ifError(result.error)
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /Expected port to be an integer from 1 to 65535/u)
})

test('the Admin launcher preserves inherited Node options for the Ainess child', t => {
  const directory = mkdtempSync(join(tmpdir(), '9z-admin-cli-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const envFile = join(directory, 'local.env')
  const preload = join(directory, 'preload.cjs')
  const marker = join(directory, 'loaded')
  writeFileSync(envFile, 'REGISTRY_PORT=invalid\n')
  writeFileSync(preload, `require('node:fs').appendFileSync(${JSON.stringify(marker)}, 'loaded\\n')\n`)
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: directory,
    NODE_OPTIONS: `--require=${JSON.stringify(preload)}`,
  }
  delete env.REGISTRY_HOST
  delete env.REGISTRY_PORT
  const result = spawnSync(process.execPath, ['--', resolve(packageRoot, 'dist/cli.js'), '--env-file', envFile], {
    cwd: directory,
    encoding: 'utf8',
    env,
    timeout: 10_000,
  })
  assert.ifError(result.error)
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /Expected port to be an integer from 1 to 65535/u)
  assert.equal(readFileSync(marker, 'utf8'), 'loaded\nloaded\n')
})
