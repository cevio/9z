import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { RegistryClient } from '@ainess/registry-client'
import { RegistryServer } from '@ainess/registry-server'

const run = promisify(execFile)
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
const name = '@9z/home-server'

async function fixture(root: string, version: string) {
  const dir = join(root, version)
  await mkdir(join(dir, 'dist'), { recursive: true })
  const manifest = { name, version, type: 'module', bin: { 'home-server': 'dist/cli.js' } }
  await writeFile(join(dir, 'package.json'), JSON.stringify(manifest))
  const shared = JSON.stringify(import.meta.resolve('@9z/service-start-shared'))
  await writeFile(
    join(dir, 'dist/cli.js'),
    `
import { runServiceCli } from ${shared}
if (process.env.REGISTRY_PORT) throw new Error('Only Ainess should load the environment file')
await runServiceCli({
  name: 'home-server',
  packageName: '${name}',
  description: 'Home',
  config: new URL('ainess.config.js', import.meta.url),
})
`,
  )
  await writeFile(
    join(dir, 'dist/ainess.config.js'),
    `
import { RegistryClient } from ${JSON.stringify(import.meta.resolve('@ainess/registry-client'))}
import { registryAddressFromEnv } from ${shared}
export default {
  async start() {
    const address = registryAddressFromEnv()
    const registry = await RegistryClient.connect(address)
    await registry.discovery.register({ ...address, services: ['home'] })
    return { stop: () => registry.close() }
  },
}
`,
  )
  const { stdout } = await run('npm', ['pack', '--ignore-scripts', '--silent'], { cwd: dir })
  return { manifest, archive: await readFile(join(dir, stdout.trim())) }
}

async function pm2Workspace(t: TestContext) {
  const root = await realpath(await mkdtemp('/tmp/9z-lifecycle-'))
  const env = {
    HOME: root,
    PATH: process.env.PATH,
    PM2_HOME: join(root, 'pm2'),
    NO_COLOR: '1',
    npm_config_fetch_retries: '0',
  }
  const pm = (...args: string[]) => run('pm2', args, { env, cwd: root, timeout: 12000 })
  t.after(async () => {
    try {
      await pm('kill')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
  const command = async (...args: string[]) => {
    const pending = run(process.execPath, ['--', cli, ...args], { env, cwd: root, timeout: 40000 })
    const answer = (data: Buffer) => {
      if (/确认.*[?？]/u.test(data.toString())) pending.child.stdin?.write('y\n')
    }
    pending.child.stdout?.on('data', answer)
    pending.child.stderr?.on('data', answer)
    return (await pending).stdout
  }
  return { root, pm, command }
}

test('batch start records only successful environment switches and can resume without overrides', async t => {
  const { root, command } = await pm2Workspace(t)
  const envFile = join(root, 'original.env')
  const alternate = join(root, 'new.env')
  const inventory = join(root, '.9z/services.json')
  const items = [name, '@9z/blog-server'].map(name => ({ name, version: '1.0.0', envFile }))
  for (const { name, version } of items) {
    const short = name.slice(4)
    const dir = join(root, '.9z/services', short, version)
    const pkg = join(dir, 'node_modules', name)
    await mkdir(join(pkg, 'dist'), { recursive: true })
    await writeFile(join(dir, 'package.json'), JSON.stringify({ dependencies: { [name]: version } }))
    await writeFile(join(pkg, 'package.json'), JSON.stringify({ name, version, bin: { [short]: 'dist/cli.js' } }))
    await writeFile(join(pkg, 'dist/cli.js'), 'setInterval(()=>{},1000)')
    await writeFile(join(pkg, 'dist/ainess.config.js'), '')
  }
  await writeFile(envFile, '')
  await writeFile(alternate, '')
  await writeFile(inventory, JSON.stringify(items))
  const shadow = join(root, '.9z/services/blog-server/1.0.0/node_modules/@9z/blog-server/dist/package.json')
  await writeFile(shadow, JSON.stringify({ version: '0.0.1' }))
  await assert.rejects(command('start', '--env-file', alternate), /PM2.*版本.*blog-server/u)
  assert.deepEqual(JSON.parse(await readFile(inventory, 'utf8')), [{ ...items[0], envFile: alternate }, items[1]])
  await rm(shadow)
  await command('start')
  await command('doctor')
})

test('npm → isolated PM2 → verified upgrade → offline rollback preserves the original running set', {
  timeout: 300_000,
}, async t => {
  const { root, pm, command } = await pm2Workspace(t)
  const registry = await RegistryServer.listen({ host: '127.0.0.1', port: 0 })
  const observer = await RegistryClient.connect(registry.address)
  async function assertPm2Version(version: string) {
    const row = (await pm('list')).stdout.split('\n').find(line => line.includes(name) && line.includes(' 9z '))
    assert.ok(row?.includes(` ${version} `), `pm2 list should show ${name}@${version}, got ${row}`)
  }
  const npm = createServer()
  t.after(async () => {
    npm.close()
    await observer.close()
    await registry.close()
  })
  const versions = await Promise.all(['1.0.0', '1.1.0'].map(v => fixture(root, v)))
  npm.listen(0, '127.0.0.1')
  await once(npm, 'listening')
  const address = npm.address()
  assert.ok(address && typeof address === 'object')
  const base = `http://127.0.0.1:${address.port}/`
  await writeFile(join(root, '.npmrc'), `registry=${base}\n`)
  await mkdir(join(root, '.registry'))
  await writeFile(join(root, '.registry', '.env'), `REGISTRY_PORT=${registry.address.port}\n`)
  npm.on('request', (req, res) => {
    const archive = versions.find(v => req.url === `/${v.manifest.version}.tgz`)
    if (archive) return res.end(archive.archive)
    if (decodeURIComponent(req.url ?? '') !== `/${name}`) {
      res.writeHead(404)
      return res.end()
    }
    res.setHeader('content-type', 'application/json')
    res.end(
      JSON.stringify({
        name,
        'dist-tags': { latest: '1.1.0' },
        versions: Object.fromEntries(
          versions.map(({ manifest: m }) => [m.version, { ...m, dist: { tarball: `${base + m.version}.tgz` } }]),
        ),
      }),
    )
  })

  await pm('ping')
  const other = join(root, 'other.cjs')
  await writeFile(other, 'setInterval(()=>{},1000)')
  await pm('start', other, '--namespace', 'other', '--name', name)
  const foreign = JSON.parse((await pm('jlist')).stdout)[0]

  await command('install', `${name}@1.0.0`, '--start')
  for (let i = 0; i < 40 && !(await observer.discovery.list({ service: 'home' })).length; i++)
    await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal((await observer.discovery.list({ service: 'home' })).length, 1)
  assert.match(await command('status'), /1\.0\.0.*online/u)
  await assertPm2Version('1.0.0')
  const entries = JSON.parse((await pm('jlist')).stdout)
  const managed = entries.find((p: { pm2_env: { namespace: string } }) => p.pm2_env.namespace === '9z')
  assert.deepEqual(managed.pm2_env.node_args, ['--'])
  assert.equal(managed.pm2_env.NINEZ_LAUNCH_ID, undefined)
  const old = join(root, '.9z/services/home-server/1.0.0')
  await command('doctor')
  await command('start', name)
  assert.match(await command('update', '--check'), /1\.1\.0/u)
  await command('deploy', 'start')
  await assert.rejects(command('deploy', 'start'), /回滚点/u)
  await command('update')
  await assertPm2Version('1.0.0')
  await assert.rejects(command('deploy', 'complete'), /版本|切换/u)
  await command('restart')
  assert.match(await command('status'), /1\.1\.0.*online/u)
  await assertPm2Version('1.1.0')
  await assert.rejects(command('install', `${name}@1.0.0`), /降级/u)
  npm.close()
  const manifest = join(old, 'node_modules', name, 'package.json')
  const original = await readFile(manifest, 'utf8')
  await writeFile(manifest, original.replace('1.0.0', '1.0.1'))
  await assert.rejects(command('deploy', 'rollback'), /版本/u)
  assert.match(await command('deploy', 'status'), /1\.1\.0/u)
  assert.match(await command('status'), /1\.1\.0.*online/u)
  await writeFile(manifest, original)
  await command('deploy', 'rollback')
  assert.match(await command('status'), /1\.0\.0.*online/u)
  await assertPm2Version('1.0.0')
  await command('install', `${name}@1.1.0`, '--start')
  assert.match(await command('deploy', 'status'), /1\.0\.0.*1\.1\.0/u)
  await command('deploy', 'complete')
  assert.match(await command('deploy', 'status'), /没有/u)
  const current = join(root, '.9z/services/home-server/1.1.0/node_modules', name, 'package.json')
  const saved = await readFile(current, 'utf8')
  await rm(current)
  await command('stop')
  await writeFile(current, saved)
  assert.equal((await observer.discovery.list({ service: 'home' })).length, 0)
  await command('deploy', 'start')
  await command('start', name)
  await command('deploy', 'rollback')
  assert.match(await command('status'), /stopped/u)
  const shadow = join(current, '..', 'dist/package.json')
  await writeFile(shadow, JSON.stringify({ type: 'module', version: '0.0.1' }))
  await assert.rejects(command('start', name), /PM2.*版本/u)
  await rm(shadow)
  const alternate = 'service env'
  await writeFile(join(root, alternate), `REGISTRY_PORT=${registry.address.port}\n`)
  await command('start', name, '--env-file', alternate)
  await assertPm2Version('1.1.0')
  const inventory = JSON.parse(await readFile(join(root, '.9z/services.json'), 'utf8'))
  assert.equal(inventory[0].envFile, join(root, alternate))
  await command('deploy', 'start')
  await command('uninstall', name)
  await command('deploy', 'rollback')
  await assertPm2Version('1.1.0')
  await command('deploy', 'start')
  await command('uninstall', name)
  assert.equal(await readFile(current, 'utf8'), saved)
  await command('deploy', 'complete')
  await assert.rejects(readFile(current), { code: 'ENOENT' })
  const rest = JSON.parse((await pm('jlist')).stdout)
  assert.equal(rest.length, 1)
  assert.equal(rest[0].pid, foreign.pid)
  assert.equal(rest[0].pm2_env.status, 'online')
})
