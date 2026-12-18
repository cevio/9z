import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { testSetupInit, setupWorkspace, save, type Answer } from '@9z/setup-shared/testing'

const basic: Answer[] = [
  ['HTTP 端口', ''],
  ['上传暂存目录', '/tmp/gateway'],
]
test('gateway setup keeps the minimal config and preserves advanced values unless edited', async t => {
  const { setup, readYaml, path } = await setupWorkspace(t, import.meta.url)
  await setup([...basic, ['高级参数', ''], ['启用 MCP', ''], save])
  assert.deepEqual(await readYaml('gateway'), { http: { port: 3000, uploadDirectory: '/tmp/gateway' } })
  await writeFile(path('gateway'), 'http:\n  port: 0\n  maxUploadFiles: 9 # files\nother: keep\n')
  await setup([
    ...basic,
    ['高级参数', 'n'],
    ['启用 MCP', 'y'],
    ['MCP 对外', 'https://example.org/'],
    ['有效的来源', '\x15https://example.org'],
    save,
  ])
  assert.deepEqual(await readYaml('gateway'), {
    http: { port: 0, uploadDirectory: '/tmp/gateway', maxUploadFiles: 9 },
    mcp: { origin: 'https://example.org' },
    other: 'keep',
  })
  assert.match(await readFile(path('gateway'), 'utf8'), /# files/u)
  await setup([...basic, ['高级参数', 'n'], ['启用 MCP', 'n'], save])
  assert.equal((await readYaml('gateway')).mcp, undefined)
})

test('gateway setup accepts a system port and validates optional size and time limits', async t => {
  const { setup, readYaml } = await setupWorkspace(t, import.meta.url)
  await setup([
    ['HTTP 端口', '65536'],
    ['65535', '\x150'],
    ['上传暂存目录', 'cache'],
    ['绝对路径', '\x15/tmp/cache'],
    ['高级参数', 'y'],
    ['shutdownTimeoutMs', '0'],
    ['maxJsonBytes', '1234'],
    ['maxUploadBytes', '1024'],
    ['maxUploadFileBytes', '512'],
    ['maxUploadFiles', '0'],
    ['正整数', '\x152'],
    ['maxUploadFields', '4'],
    ['maxUploadFieldBytes', '80'],
    ['uploadReceiveTimeoutMs', '12000'],
    ['uploadTtlMs', '15000'],
    ['启用 MCP', 'n'],
    save,
  ])
  assert.deepEqual((await readYaml('gateway')).http, {
    port: 0,
    uploadDirectory: '/tmp/cache',
    shutdownTimeoutMs: 0,
    maxJsonBytes: 1234,
    maxUploadBytes: 1024,
    maxUploadFileBytes: 512,
    maxUploadFiles: 2,
    maxUploadFields: 4,
    maxUploadFieldBytes: 80,
    uploadReceiveTimeoutMs: 12000,
    uploadTtlMs: 15000,
  })
})

test('gateway setup writes a numeric port even if the previous YAML tag was a string', async t => {
  const { setup, readYaml, path, configs } = await setupWorkspace(t, import.meta.url)
  await mkdir(configs, { recursive: true })
  await writeFile(path('gateway'), 'http:\n  port: !!str 1234 # public\n')
  await setup([...basic, ['高级参数', ''], ['启用 MCP', ''], save])
  assert.equal((await readYaml('gateway')).http.port, 1234)
  assert.match(await readFile(path('gateway'), 'utf8'), /# public/u)
})

test('gateway setup cannot save invalid existing limits when advanced parameters are skipped', async t => {
  const { setup, path, configs } = await setupWorkspace(t, import.meta.url)
  const file = path('gateway')
  await mkdir(configs, { recursive: true })
  const original = 'http:\n  maxUploadFiles: 0\n'
  await writeFile(file, original)
  const output = await setup([...basic, ['高级参数', 'n']], [], 1)
  assert.match(output, /http.maxUploadFiles/u)
  assert.equal(await readFile(file, 'utf8'), original)
})

testSetupInit(import.meta.url, 'gateway')
