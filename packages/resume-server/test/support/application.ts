import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { ConfigCenterServer } from '@ainess/config-center-server'
import { RegistryServer } from '@ainess/registry-server'
import pg from 'pg'
import { createResumeApp } from '../../dist/app.js'

export const databaseUrl = process.env.RESUME_PG_TEST_URL
const host = '127.0.0.1'

export async function startResume(t: TestContext) {
  const cleanup = new AsyncDisposableStack()
  t.after(() => cleanup.disposeAsync())
  const schema = `resume_${randomUUID().replaceAll('-', '')}`
  const db = new pg.Client({ connectionString: databaseUrl })
  await db.connect()
  cleanup.defer(() => db.end())
  await db.query(`CREATE SCHEMA "${schema}"`)
  cleanup.defer(async () => {
    await db.query(`DROP SCHEMA "${schema}" CASCADE`)
  })
  const directory = await mkdtemp(join(tmpdir(), '9z-resume-'))
  cleanup.defer(() => rm(directory, { recursive: true, force: true }))
  const socket = join(directory, 'redis.sock')
  const clusterNodes = process.env.RESUME_TEST_REDIS_NODES
  if (!clusterNodes) {
    const redis = spawn('redis-server', [
      '--port',
      '0',
      '--unixsocket',
      socket,
      '--save',
      '',
      '--appendonly',
      'no',
      '--dir',
      directory,
    ])
    cleanup.defer(async () => {
      if (redis.exitCode !== null || redis.signalCode !== null) return
      const exited = once(redis, 'exit')
      redis.kill()
      await exited
    })
    await new Promise<void>((resolve, reject) => {
      redis.once('error', reject)
      redis.once('exit', code => reject(new Error(`Redis exited before listening: ${code}`)))
      redis.stdout.setEncoding('utf8').on('data', (line: string) => {
        if (line.includes('ready to accept connections')) resolve()
      })
    })
  }
  const config = clusterNodes ? { startupNodes: JSON.parse(clusterNodes) } : { path: socket }
  await writeFile(join(directory, 'redis.config.yaml'), JSON.stringify(config))
  await writeFile(
    join(directory, 'typeorm.config.yaml'),
    JSON.stringify({ url: databaseUrl, schema, synchronize: true }),
  )
  const listener = createServer().listen(0, host)
  await once(listener, 'listening')
  const address = listener.address()
  if (!address || typeof address === 'string') throw new Error('No TCP address')
  await new Promise<void>(resolve => listener.close(() => resolve()))
  await writeFile(
    join(directory, 'gateway.config.yaml'),
    JSON.stringify({
      mcp: { origin: `http://${host}:${address.port}` },
      http: { port: address.port, uploadDirectory: join(directory, 'uploads') },
    }),
  )
  await writeFile(
    join(directory, 'user-center.config.yaml'),
    JSON.stringify({
      verification: { secret: randomUUID() },
      smtp: { host, port: 1025, tls: 'none', from: { address: 'hello@example.org' } },
    }),
  )
  await writeFile(join(directory, 'resume.config.yaml'), JSON.stringify({ origin: `http://${host}:${address.port}` }))
  const registry = await RegistryServer.listen({ host, port: 0 })
  cleanup.defer(() => registry.close())
  const center = await ConfigCenterServer.listen({ directory, registry: registry.address, host, port: 0 })
  cleanup.defer(() => center.close())
  async function start() {
    const app = await createResumeApp(registry.address).start()
    cleanup.defer(() => app.stop())
    return app
  }
  await db.query(`SET search_path TO "${schema}"`)
  const app = await start()
  return { app, db, schema, start, registry, directory, cleanup }
}
