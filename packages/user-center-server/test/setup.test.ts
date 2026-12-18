import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { testSetupInit, setupWorkspace, save, type Answer } from '@9z/setup-shared/testing'

const server: Answer[] = [
  ['SMTP 主机', 'smtp.example.org'],
  ['SMTP 端口', ''],
  ['SMTP 加密', ''],
]
const sender: Answer[] = [
  ['发件人名称', ''],
  ['发件人邮箱', 'me@example.org'],
]

test('user setup generates one persistent secret, masks credentials and validates passkey origins', async t => {
  const { setup, readYaml, path } = await setupWorkspace(t, import.meta.url)
  const output = await setup([
    ...server,
    ['SMTP 认证', 'y'],
    ['SMTP 用户名', 'user'],
    ['SMTP 密码', 'smtp-secret'],
    ...sender,
    ['启用 Passkey', 'y'],
    ['RP ID', 'example.org'],
    ['可信来源', 'https://example.net'],
    ['子域', '\x15https://example.org,https://www.example.org'],
    save,
  ])
  const config = await readYaml('user-center')
  assert.match(config.verification.secret, /^[a-f0-9]{64}$/u)
  assert.deepEqual(config.smtp, {
    host: 'smtp.example.org',
    port: 465,
    tls: 'tls',
    username: 'user',
    password: 'smtp-secret',
    from: { address: 'me@example.org' },
  })
  assert.deepEqual(config.passkey, { rpId: 'example.org', origins: ['https://example.org', 'https://www.example.org'] })
  const before = await readFile(path('user-center'), 'utf8')
  const again = await setup([
    ...server,
    ['SMTP 认证', ''],
    ['SMTP 用户名', ''],
    ['SMTP 密码', ''],
    ...sender,
    ['启用 Passkey', ''],
    ['RP ID', ''],
    ['可信来源', ''],
  ])
  assert.match(again, /没有变化/u)
  assert.ok(!(output + again).includes(config.verification.secret))
  assert.doesNotMatch(output + again, /smtp-secret/u)
  assert.equal(await readFile(path('user-center'), 'utf8'), before)
  await setup([...server, ['SMTP 认证', 'n'], ...sender, ['启用 Passkey', 'n'], save])
  const next = await readYaml('user-center')
  assert.equal(next.verification.secret, config.verification.secret)
  assert.deepEqual(next.smtp, { host: 'smtp.example.org', port: 465, tls: 'tls', from: { address: 'me@example.org' } })
  assert.equal(next.passkey, undefined)
})

test('user setup supports unauthenticated SMTP and never replaces an existing invalid secret silently', async t => {
  const { setup, path, configs, readYaml } = await setupWorkspace(t, import.meta.url)
  const file = path('user-center')
  await mkdir(configs, { recursive: true })
  const original = 'verification:\n  secret: invalid-secret\n'
  await writeFile(file, original)
  const failure = await setup([], [], 1)
  assert.match(failure, /verification.secret/u)
  assert.doesNotMatch(failure, /invalid-secret/u)
  assert.equal(await readFile(file, 'utf8'), original)
  await writeFile(file, '# keep\nextra: test\n')
  await setup([...server, ['SMTP 认证', 'n'], ...sender, ['启用 Passkey', 'n'], save])
  const config = await readYaml('user-center')
  assert.equal(config.extra, 'test')
  assert.equal(config.passkey, undefined)
  assert.equal(config.smtp.username, undefined)
  assert.equal(config.smtp.password, undefined)
  assert.match(await readFile(file, 'utf8'), /# keep/u)
})

test('an invalid SMTP host cannot expose a nested password in the prompt', async t => {
  const { setup, path, configs } = await setupWorkspace(t, import.meta.url)
  await mkdir(configs, { recursive: true })
  const original = 'smtp:\n  host:\n    password: nested-secret\n'
  await writeFile(path('user-center'), original)
  const output = await setup([], [], 1)
  assert.doesNotMatch(output, /nested-secret/u)
  assert.match(output, /SMTP 主机/u)
  assert.equal(await readFile(path('user-center'), 'utf8'), original)
})

test('the whole Passkey section must pass the same strict schema as the running service', async t => {
  const { setup, path, configs } = await setupWorkspace(t, import.meta.url)
  const file = path('user-center')
  await mkdir(configs, { recursive: true })
  const original = 'passkey:\n  unknownOption: unused\n'
  await writeFile(file, original)
  const output = await setup(
    [
      ...server,
      ['SMTP 认证', 'n'],
      ...sender,
      ['启用 Passkey', 'y'],
      ['RP ID', 'example.org'],
      ['可信来源', 'https://example.org'],
    ],
    [],
    1,
  )
  assert.match(output, /请检查 passkey/u)
  assert.equal(await readFile(file, 'utf8'), original)
})

testSetupInit(import.meta.url, 'user-center')
