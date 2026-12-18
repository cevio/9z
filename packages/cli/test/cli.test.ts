import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
const run = promisify(execFile)

test('CLI exposes deployment commands and rejects ambiguous packages before npm', async t => {
  const root = await mkdtemp(join(tmpdir(), '9z-cli-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const command = (...args: string[]) =>
    run(process.execPath, ['--', cli, ...args], {
      env: { PATH: process.env.PATH, HOME: root, PM2_HOME: join(root, 'pm2') },
    })
  const { stdout } = await command('--help')
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal((await command('--version')).stdout.trim(), manifest.version)
  for (const name of [
    'setup',
    'install',
    'uninstall',
    'start',
    'stop',
    'restart',
    'status',
    'logs',
    'doctor',
    'update',
    'deploy',
  ]) {
    assert.match(stdout, new RegExp(name))
  }
  for (const invalid of [
    '@9z/blog-server@latest',
    '@9z/blog-server@^1',
    '@9z/ui-shared',
    '../../bad',
    '@x/blog-server',
  ]) {
    await assert.rejects(command('install', invalid), /服务包|版本/u)
  }
  assert.match((await command('deploy', 'status')).stdout, /没有|暂无/u)
  assert.match((await command('status')).stdout, /暂无/u)
  const install = command('install', '@9z/blog-server@1.2.3')
  install.child.stdin?.end('n\n')
  assert.match((await install).stdout, /已取消安装/u)
  await assert.rejects(stat(join(root, '.9z')), { code: 'ENOENT' })
})

test('doctor reports independent failures even if PM2 is unavailable', async t => {
  const root = await mkdtemp(join(tmpdir(), '9z-doctor-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await assert.rejects(
    run(process.execPath, ['--', cli, 'doctor', '--env-file', root], { env: { PATH: root, HOME: root } }),
    (error: Error & { stdout: string }) => {
      assert.match(error.stdout, /PM2.*失败/u)
      assert.match(error.stdout, /npm.*失败/u)
      assert.match(error.stdout, /环境文件/u)
      return true
    },
  )
})
