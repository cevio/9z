import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { registryAddressFromEnv } from '@9z/service-start-shared'

test('registry defaults and environment values use the shared startup contract', () => {
  assert.deepEqual(registryAddressFromEnv({}), { host: '127.0.0.1', port: 9900 })
  assert.deepEqual(registryAddressFromEnv({ REGISTRY_HOST: 'registry', REGISTRY_PORT: '1234' }), {
    host: 'registry',
    port: 1234,
  })
})

test('the service CLI passes Node conditions and forwards termination to Ainess cleanup', async t => {
  const root = await mkdtemp(join(tmpdir(), '9z-service-start-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'local.env'), 'START_FIXTURE=ready\n')
  await writeFile(
    join(root, 'service.mjs'),
    `
    export default { start() {
      const timer = setTimeout(() => process.exit(2), 10_000)
      console.log(JSON.stringify([process.env.START_FIXTURE, process.execArgv.includes('--conditions=react-server')]))
      return { stop() { clearTimeout(timer); console.log('stopped') } }
    } }
  `,
  )
  await writeFile(
    join(root, 'launcher.mjs'),
    `
    import { runServiceCli } from ${JSON.stringify(import.meta.resolve('@9z/service-start-shared'))}
    await runServiceCli({ name: 'fixture-server', description: 'Fixture', packageName: 'fixture-server',
      config: new URL('./service.mjs', import.meta.url), nodeArgs: ['--conditions=react-server'] })
  `,
  )
  const child = spawn(process.execPath, ['--', 'launcher.mjs', '--env-file', 'local.env'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const closed = once(child, 'close')
  const lines = createInterface({ input: child.stdout })
  t.after(async () => {
    lines.close()
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
    await closed
  })

  const [ready] = await once(lines, 'line', { signal: AbortSignal.timeout(8_000) })
  assert.deepEqual(JSON.parse(ready), ['ready', true])
  const stopped = once(lines, 'line', { signal: AbortSignal.timeout(8_000) })
  child.kill('SIGTERM')
  assert.deepEqual(await stopped, ['stopped'])
  assert.deepEqual(await closed, [0, null])
})
