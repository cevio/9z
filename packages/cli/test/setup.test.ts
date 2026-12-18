import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { parseEnv } from 'node:util'
import { setupWorkspace, save, type Answer } from '@9z/setup-shared/testing'
import { registryAddressFromEnv } from '@9z/service-start-shared'
import { parseConfigDocument } from '@ainess/config-center-shared'
import { parse } from 'yaml'

const down = '\x1b[B'
const edit: Answer = ['9z 站点配置', down]
const postgresOnly = `${down} `
const redisOnly = `${down}${down} `
async function workspace(t: TestContext) {
  const work = await setupWorkspace(t, import.meta.url)
  const env = join(work.root, '.registry/.env')
  return { ...work, env, typeorm: work.path('typeorm'), redis: work.path('redis') }
}

const registry: Answer[] = [
  ['注册中心地址', ''],
  ['注册中心端口', ''],
]
const database: Answer[] = [
  ['数据库地址', ''],
  ['数据库端口', ''],
  ['数据库用户名', ''],
  ['数据库密码', ''],
  ['数据库名称', ''],
  ['数据库 Schema', ''],
]

test('editing only Registry respects the selection and reuses the service startup defaults', async t => {
  const { setup, root, env, configs } = await workspace(t)
  const output = await setup([edit, ['选择配置项', ' '], ...registry, save])
  assert.match(output, /REGISTRY_HOST/u)
  assert.equal(await readFile(env, 'utf8'), 'REGISTRY_HOST=127.0.0.1\nREGISTRY_PORT=9900\n')
  assert.deepEqual(registryAddressFromEnv(parseEnv(await readFile(env, 'utf8'))), registryAddressFromEnv({}))
  assert.equal((await stat(env)).mode & 0o777, 0o600)
  await assert.rejects(stat(configs), { code: 'ENOENT' })
  await assert.rejects(stat(join(root, '.9z')), { code: 'ENOENT' })
  const before = await stat(env)
  assert.match(await setup([edit, ['选择配置项', ' '], ...registry]), /没有变化/u)
  assert.equal((await stat(env)).ino, before.ino)
})

test('setup validates endpoints, respects --env-file and preserves unrelated lines and comments', async t => {
  const { setup, env, root } = await workspace(t)
  const custom = join(root, 'my env')
  const other = '# note\r\nKEY="hidden\r\nREGISTRY_PORT=9999\r\n"\r\n'
  await writeFile(custom, `${other}export REGISTRY_HOST="old" # address\r\nREGISTRY_PORT=9900\r\n`)
  const output = await setup(
    [
      edit,
      ['选择配置项', ' '],
      ['注册中心地址', 'http://bad'],
      ['有效的 IP', '\x15registry.internal'],
      ['注册中心端口', '65536'],
      ['65535', '\x151234'],
      save,
    ],
    ['--env-file', 'my env'],
  )
  const saved = await readFile(custom, 'utf8')
  assert.ok(saved.startsWith(other))
  assert.match(saved, /# address/u)
  assert.deepEqual(registryAddressFromEnv(parseEnv(saved)), { host: 'registry.internal', port: 1234 })
  assert.doesNotMatch(output, /hidden/u)
  assert.match(output, /REGISTRY_HOST.*old.*registry.internal/u)
  await assert.rejects(stat(env), { code: 'ENOENT' })
})

test('setup previews and confirms all three groups once, protects secrets and writes Ainess YAML', async t => {
  const { setup, env, typeorm, redis } = await workspace(t)
  const answers: Answer[] = [
    edit,
    ['选择配置项', 'a'],
    ...registry,
    ['数据库地址', 'pg'],
    ['数据库端口', '5435'],
    ['数据库用户名', 'app'],
    ['数据库密码', 'pg#secret'],
    ['数据库名称', 'site'],
    ['数据库 Schema', 'public'],
    ['Redis 部署模式', ''],
    ['Redis 地址', 'cache'],
    ['Redis 端口', ''],
    ['Redis 密码', 'redis#secret'],
  ]
  const cancelled = await setup([...answers, ['确认保存', 'n']])
  assert.match(cancelled, /取消/u)
  for (const path of [env, typeorm, redis]) await assert.rejects(stat(path), { code: 'ENOENT' })
  const output = await setup([...answers, save])
  assert.doesNotMatch(cancelled + output, /pg#secret|redis#secret/u)
  assert.match(output, /synchronize.*true/u)
  assert.match(output, /重启相关服务/u)
  assert.match(output, /在线服务/u)
  for (const path of [env, typeorm, redis]) assert.equal((await stat(path)).mode & 0o777, 0o600)
  const pg = parse(await readFile(typeorm, 'utf8'))
  const cache = parse(await readFile(redis, 'utf8'))
  parseConfigDocument(pg)
  parseConfigDocument(cache)
  assert.deepEqual(pg, {
    type: 'postgres',
    host: 'pg',
    port: 5435,
    username: 'app',
    password: 'pg#secret',
    database: 'site',
    schema: 'public',
    synchronize: true,
  })
  assert.deepEqual(cache, { host: 'cache', port: 6379, password: 'redis#secret' })
})

test('editing TypeORM enables synchronization and keeps the password, extra options and comments', async t => {
  const { setup, configs, typeorm, redis, env } = await workspace(t)
  await mkdir(configs, { recursive: true })
  await writeFile(typeorm, '# origin\nhost: db\npassword: top-secret\nssl: true # tls\nsynchronize: false # sync\n')
  await writeFile(redis, 'invalid: [')
  const output = await setup([edit, ['选择配置项', postgresOnly], ...database, save])
  assert.doesNotMatch(output, /top-secret/u)
  assert.match(output, /原值.*新值/u)
  assert.match(output, /synchronize.*false.*true/u)
  const saved = await readFile(typeorm, 'utf8')
  for (const comment of ['# origin', '# tls', '# sync']) assert.ok(saved.includes(comment))
  assert.deepEqual(parse(saved), {
    type: 'postgres',
    host: 'db',
    port: 5432,
    username: 'postgres',
    password: 'top-secret',
    database: '9z',
    schema: 'public',
    ssl: true,
    synchronize: true,
  })
  assert.equal(await readFile(redis, 'utf8'), 'invalid: [')
  await assert.rejects(stat(env), { code: 'ENOENT' })
})

test('Redis Cluster can be created, edited and switched back without conflicting keys', async t => {
  const { setup, configs, redis } = await workspace(t)
  await mkdir(configs, { recursive: true })
  await writeFile(redis, '# shared\nhost: old\nport: 6379\npassword: cache-secret\n')
  const output = await setup([
    edit,
    ['选择配置项', redisOnly],
    ['Redis 部署模式', down],
    ['启动节点', 'db1:6379,db2:6380'],
    ['Redis 密码', ''],
    save,
  ])
  assert.doesNotMatch(output, /cache-secret/u)
  assert.match(await readFile(redis, 'utf8'), /# shared/u)
  assert.deepEqual(parse(await readFile(redis, 'utf8')), {
    startupNodes: [
      { host: 'db1', port: 6379 },
      { host: 'db2', port: 6380 },
    ],
    clusterOptions: { redisOptions: { password: 'cache-secret' } },
  })
  const original = (await readFile(redis, 'utf8')).replace(
    'clusterOptions:',
    'clusterOptions:\n  scaleReads: slave # keep',
  )
  await writeFile(redis, original)
  await setup([
    edit,
    ['选择配置项', redisOnly],
    ['Redis 部署模式', ''],
    ['启动节点', ''],
    ['Redis 密码', 'changed!'],
    save,
  ])
  const edited = await readFile(redis, 'utf8')
  assert.match(edited, /scaleReads: slave # keep/u)
  assert.equal(parse(edited).clusterOptions.redisOptions.password, 'changed!')
  await setup([
    edit,
    ['选择配置项', redisOnly],
    ['Redis 部署模式', '\x1b[A'],
    ['Redis 地址', '127.0.0.1'],
    ['Redis 端口', '6380'],
    ['Redis 密码', ''],
    save,
  ])
  assert.deepEqual(parse(await readFile(redis, 'utf8')), { host: '127.0.0.1', port: 6380, password: 'changed!' })
})

test('invalid selected YAML cannot leak secrets or commit earlier changes', async t => {
  const { setup, configs, env, typeorm } = await workspace(t)
  await mkdir(configs, { recursive: true })
  const broken = 'password: [do-not-print\n'
  await writeFile(typeorm, broken)
  const output = await setup([edit, ['选择配置项', 'a'], ...registry], [], 1)
  assert.match(output, /typeorm\.config\.yaml/u)
  assert.doesNotMatch(output, /do-not-print/u)
  assert.equal(await readFile(typeorm, 'utf8'), broken)
  await assert.rejects(stat(env), { code: 'ENOENT' })
})

test('editing cluster addresses preserves per-node options and comments', async t => {
  const { setup, configs, redis } = await workspace(t)
  await mkdir(configs, { recursive: true })
  await writeFile(redis, 'startupNodes:\n  - host: db1 # primary\n    port: 6379\n    username: local\n')
  await setup([
    edit,
    ['选择配置项', redisOnly],
    ['Redis 部署模式', ''],
    ['启动节点', 'db1:0'],
    ['有效的启动节点', '\x15db2:6380,[::1]:6381'],
    ['Redis 密码', ''],
    save,
  ])
  const saved = await readFile(redis, 'utf8')
  assert.match(saved, /# primary/u)
  assert.deepEqual(parse(saved).startupNodes, [
    { host: 'db2', port: 6380, username: 'local' },
    { host: '::1', port: 6381 },
  ])
})

test('replacing a tagged Redis password writes the exact new string without exposing it', async t => {
  const { setup, configs, redis, readYaml } = await workspace(t)
  await mkdir(configs, { recursive: true })
  await writeFile(redis, 'host: cache\nport: 6379\npassword: !!int 123456 # keep\n')
  const output = await setup([
    edit,
    ['选择配置项', redisOnly],
    ['Redis 部署模式', ''],
    ['Redis 地址', ''],
    ['Redis 端口', ''],
    ['Redis 密码', 'new-redis-key'],
    save,
  ])
  assert.doesNotMatch(output, /123456|new-redis-key/u)
  assert.match(await readFile(redis, 'utf8'), /# keep/u)
  assert.equal((await readYaml('redis')).password, 'new-redis-key')
})

test('a Registry override cannot replace a shared or service config file', async t => {
  const { setup, configs, redis, path } = await workspace(t)
  await mkdir(configs, { recursive: true })
  const original = 'host: cache\n'
  await writeFile(redis, original)
  const output = await setup([edit, ['选择配置项', ' ']], ['--env-file', redis], 1)
  assert.match(output, /环境文件.*YAML/u)
  assert.equal(await readFile(redis, 'utf8'), original)
  const init = await setup([['9z 站点配置', '']], ['--env-file', path('media')], 1)
  assert.match(init, /环境文件.*YAML/u)
  await assert.rejects(stat(path('media')), { code: 'ENOENT' })
})

test('Registry recognizes config directory aliases even before creating the YAML or installing packages', async t => {
  const { root, setup, configs } = await workspace(t)
  await mkdir(join(root, '.registry'))
  await symlink(join(root, '.registry'), join(root, 'alias'), 'dir')
  const missing = 'alias/configs/media.CONFIG.YAML'
  const init: Answer = ['9z 站点配置', '']
  const output = await setup([init], ['--env-file', 'alias/configs/media.config.yaml'], 1)
  assert.match(output, /环境文件.*YAML/u)
  if (existsSync(join(root, '.REGISTRY'))) {
    assert.match(await setup([init], ['--env-file', missing], 1), /环境文件.*YAML/u)
    assert.match(await setup([init], ['--env-file', '.9Z/SERVICES.JSON'], 1), /环境文件.*安装清单/u)
  }
  await assert.rejects(stat(configs), { code: 'ENOENT' })
  await mkdir(configs)
  const media = join(configs, 'media.config.yaml')
  const original = 'directory: /srv/media\n'
  await writeFile(media, original)
  const upper = join(configs, 'media.CONFIG.YAML')
  if (!existsSync(upper)) await symlink(media, upper)
  for (const file of ['alias/configs/media.config.yaml', upper]) {
    const edited = await setup([edit, ['选择配置项', ' ']], ['--env-file', file], 1)
    assert.match(edited, /环境文件.*YAML/u)
    assert.equal(await readFile(media, 'utf8'), original)
  }
})

test('Registry rejects inventory and rollback destinations before prompting for values', async t => {
  const { root, setup } = await workspace(t)
  await mkdir(join(root, '.9z'))
  const inventory = join(root, '.9z/services.json')
  await writeFile(inventory, '[]\n')
  for (const path of ['.9z/services.json', '.9z/deploy/snapshot.json']) {
    const output = await setup([['9z 站点配置', '']], ['--env-file', path], 1)
    assert.match(output, /环境文件.*安装清单|环境文件.*回滚点/u)
  }
  assert.equal(await readFile(inventory, 'utf8'), '[]\n')
})

test('existing connection URL and Unix socket stay in their original formats', async t => {
  const { setup, configs, typeorm, redis } = await workspace(t)
  await mkdir(configs, { recursive: true })
  const url = 'postgres://user:secret-value@db/site'
  await writeFile(typeorm, `url: ${url}\nsynchronize: !!str false\n`)
  const socket = 'path: /tmp/redis.sock # local\n'
  await writeFile(redis, socket)
  const output = await setup([edit, ['选择配置项', postgresOnly], ['数据库连接 URL', ''], save])
  assert.doesNotMatch(output, /secret-value/u)
  assert.deepEqual(parse(await readFile(typeorm, 'utf8')), { type: 'postgres', url, synchronize: true })
  const unchanged = await setup([
    edit,
    ['选择配置项', redisOnly],
    ['Redis 部署模式', ''],
    ['Redis Socket 路径', ''],
    ['Redis 密码', ''],
  ])
  assert.match(unchanged, /没有变化/u)
  assert.equal(await readFile(redis, 'utf8'), socket)
})

test('setup <package> runs the selected release bin with inherited input, output and exit status', async t => {
  const { root, setup, env } = await workspace(t)
  const name = '@9z/example-server'
  const version = '1.2.3'
  const dir = join(root, '.9z/services/example-server', version, 'node_modules', name)
  await mkdir(join(dir, 'dist'), { recursive: true })
  const inventory = JSON.stringify([{ name, version, envFile: env }])
  const file = join(root, '.9z/services.json')
  await writeFile(file, inventory)
  await writeFile(
    join(dir, 'package.json'),
    JSON.stringify({ name, version, '9z': { setup: true }, bin: { 'example-server': 'dist/cli.js' } }),
  )
  await writeFile(
    join(dir, 'dist/cli.js'),
    `
    console.log('service command', JSON.stringify(process.argv.slice(2)))
    process.stdin.once('data', chunk => {
      console.error('answer', chunk.toString().trim())
      process.exit(7)
    })
  `,
  )
  const output = await setup([['service command', 'ok']], [name], 7)
  assert.match(output, /service command \["setup"\]/u)
  assert.match(output, /answer ok/u)
  assert.equal(await readFile(file, 'utf8'), inventory)
  await assert.rejects(stat(env), { code: 'ENOENT' })
})
