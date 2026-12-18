import assert from 'node:assert/strict'
import { readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setupWorkspace, save, type Answer } from '@9z/setup-shared/testing'

const init: Answer = ['9z 站点配置', '']
const install: Answer = ['确认安装', 'y']
const down = '\x1b[B'
const globalConfig: Answer[] = [
  ['注册中心地址', ''],
  ['注册中心端口', ''],
  ['数据库地址', ''],
  ['数据库端口', ''],
  ['数据库用户名', ''],
  ['数据库密码', 'hidden-value'],
  ['数据库名称', ''],
  ['数据库 Schema', ''],
  ['Redis 部署模式', ''],
  ['Redis 地址', ''],
  ['Redis 端口', ''],
  ['Redis 密码', ''],
  save,
]

// Limit PATH to this npm fixture. The CLI must neither call PM2 nor contact a real registry.
async function machine(t: TestContext) {
  // Each service spawns separate npm processes for lookup, installation and verification.
  const work = await setupWorkspace(t, import.meta.url, 60_000)
  const { root } = work
  const file = (name: string) => join(root, name)
  const bin = `
    const fs = require('node:fs')
    const name = require('../package.json').name
    const args = process.argv.slice(2).join(' ')
    fs.appendFileSync(process.env.HOME + '/commands', name + ' ' + args + '\\n')
    if (fs.existsSync(process.env.HOME + '/stop')) process.exit(9)
  `
  await writeFile(
    file('npm'),
    `#!${process.execPath}
const fs = require('node:fs')
const home = process.env.HOME
const args = process.argv.slice(2)
const [action, spec] = args
if (action === '--version') console.log('11.0.0')
else if (action === 'view') {
  fs.appendFileSync(home + '/lookups', spec + '\\n')
  console.log('"1.2.3"')
} else if (action === 'install') {
  const target = args.at(-1)
  const name = target.slice(0, target.lastIndexOf('@'))
  if (name === '@9z/home-server' && fs.existsSync(home + '/fail')) process.exit(1)
  const dir = args[args.indexOf('--prefix') + 1] + '/node_modules/' + name
  const version = target.slice(target.lastIndexOf('@') + 1)
  const enabled = ['@9z/blog-server', '@9z/media-server', '@9z/new-server'].includes(name)
  const manifest = {name, version, bin: {[name.slice(4)]: 'dist/cli.js'}}
  if (enabled) manifest['9z'] = {setup: true}
  fs.mkdirSync(dir + '/dist', {recursive:true})
  fs.writeFileSync(dir + '/package.json', JSON.stringify(manifest))
  fs.writeFileSync(dir + '/dist/cli.js', ${JSON.stringify(bin)})
  fs.writeFileSync(dir + '/dist/ainess.config.js', '')
} else if (action !== 'ls') process.exit(2)
`,
    { mode: 0o700 },
  )
  const inventory = async () => JSON.parse(await readFile(file('.9z/services.json'), 'utf8'))
  const commands = () => readFile(file('commands'), 'utf8')
  return { ...work, file, inventory, commands }
}

test('init installs the catalog, prepares global files, discovers capabilities and resumes offline', async t => {
  const { setup, file, readYaml, inventory, commands, path } = await machine(t)
  const args = ['--env-file', './site.env']
  const result = await setup([init, install, ...globalConfig], args)
  assert.match(result, /初始化完成/u)
  assert.doesNotMatch(result, /hidden-value/u)
  const items = await inventory()
  assert.equal(items.length, 10)
  const envFile = await realpath(file('site.env'))
  for (const item of items) {
    assert.equal(item.envFile, envFile)
    assert.equal(item.version, '1.2.3')
  }
  assert.equal((await readYaml('typeorm')).synchronize, true)
  assert.equal((await readYaml('redis')).port, 6379)
  assert.match(await readFile(file('site.env'), 'utf8'), /REGISTRY_PORT=9900/u)
  const sequence = '@9z/blog-server setup --init\n@9z/media-server setup --init\n'
  assert.equal(await commands(), sequence)
  await rm(file('npm'))
  await writeFile(path('typeorm'), 'existing: [leave-alone')
  await writeFile(file('site.env'), 'CUSTOM=untouched\n')
  await setup([init], args)
  assert.equal(await commands(), sequence.repeat(2))
  assert.equal(await readFile(path('typeorm'), 'utf8'), 'existing: [leave-alone')
  assert.equal(await readFile(file('site.env'), 'utf8'), 'CUSTOM=untouched\n')
  assert.deepEqual(await inventory(), items)
  await writeFile(file('stop'), '')
  assert.doesNotMatch(await setup([init], args, 9), /初始化完成/u)
  assert.equal(await commands(), `${sequence.repeat(2)}@9z/blog-server setup --init\n`)
})

test('targeted setup installs only its missing package and edit discovers it without npm', async t => {
  const { setup, file, inventory, commands } = await machine(t)
  const name = '@9z/new-server'
  await setup([install], [name])
  const items = await inventory()
  assert.equal(items.length, 1)
  assert.equal(items[0].name, name)
  await rm(file('npm'))
  await setup([], [name])
  const menu = await setup([
    ['9z 站点配置', down],
    ['选择配置项', `${down.repeat(3)} `],
  ])
  assert.match(menu, /@9z\/new-server/u)
  assert.equal(await commands(), `${name} setup\n`.repeat(3))
  await assert.rejects(stat(file('.registry')), { code: 'ENOENT' })
})

test('init cancellation and partial failures never start configuration or lose installed services', async t => {
  const { setup, file, inventory, commands } = await machine(t)
  const cancel = await setup([init, ['确认安装', 'n']])
  assert.doesNotMatch(cancel, /初始化完成/u)
  await assert.rejects(stat(file('.9z/services.json')), { code: 'ENOENT' })
  await writeFile(file('fail'), '')
  await setup([init, install], [], 1)
  assert.deepEqual(
    (await inventory()).map((item: { name: string }) => item.name),
    ['@9z/configs-server'],
  )
  await rm(file('fail'))
  await rm(file('lookups'))
  const cancelled = await setup([init, install, ...globalConfig.slice(0, -1), ['确认保存', 'n']])
  assert.doesNotMatch(cancelled, /初始化完成/u)
  assert.doesNotMatch(await readFile(file('lookups'), 'utf8'), /configs-server/u)
  assert.equal((await inventory()).length, 10)
  await assert.rejects(stat(file('.registry')), { code: 'ENOENT' })
  await assert.rejects(commands(), { code: 'ENOENT' })
  const output = await setup([], ['@9z/home-server'], 1)
  assert.match(output, /不支持.*setup/u)
})
