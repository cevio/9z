import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { decodeJson, encodeJson, publicHOMControllers, publicHOMMethodsOperation } from '@9z/gateway-shared'
import {
  loadPublishedRscProvider,
  loadPublishedRscEntry,
  prepareRscPublicationPack,
  readRscPublication,
  writeRscPublication,
} from '@9z/rsc-shared'
import { RpcPeer, RpcServer } from '@ainess/rpc'
import { RSC_FLIGHT_RUNTIME } from '@ainess/rsc/manifest'
import { Context } from '@deepseek-ai/cordis'

const rendererSource = 'export async function* render() { yield Uint8Array.of(42) }'

async function writeFixture(directory: string, moduleId: string, buildId: string, source = rendererSource) {
  const entry = 'server.mjs'
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, entry), source)
  await writeFile(
    join(directory, 'rsc-manifest.json'),
    JSON.stringify({
      version: 1,
      moduleId,
      buildId,
      runtime: RSC_FLIGHT_RUNTIME,
      entries: ['page', 'error'],
      targets: { server: entry },
      files: [
        { path: entry, size: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') },
      ],
    }),
  )
}

test('RSC publication is written atomically and verified against the provider', async t => {
  const root = await mkdtemp(join(tmpdir(), '9z-rsc-publication-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = pathToFileURL(join(root, 'rsc-publication.json'))
  const publication = { service: 'docs', directory: 'rsc/build-1' }

  await writeRscPublication(file, publication)
  assert.deepEqual(await readRscPublication(file, { service: 'docs' }), publication)
  await assert.rejects(readRscPublication(file, { service: 'users' }), /Expected an RSC publication for users/u)
  assert.deepEqual(await readdir(root), ['rsc-publication.json'])

  await writeFile(file, JSON.stringify({ ...publication, directory: 'rsc/docs/build-1' }))
  await assert.rejects(readRscPublication(file), /Expected a published RSC build directory/u)
})

test('loading a published entry binds the verified renderer to the declared provider and entry', async t => {
  const root = await mkdtemp(join(tmpdir(), '9z-rsc-entry-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const service = 'docs'
  const buildId = 'build-1'
  const entryId = 'page'
  const directory = `rsc/${buildId}`
  const file = pathToFileURL(join(root, 'rsc-publication.json'))
  await writeFixture(join(root, directory), service, buildId)
  await writeRscPublication(file, { service, directory })

  const options = { service, entryId }
  const loading = loadPublishedRscEntry(file, options)
  options.entryId = 'missing'
  const { target, render } = await loading
  assert.deepEqual(target, { moduleId: service, buildId, entryId })
  const { flight } = await render({ target, input: null, context: null })
  const chunks: Uint8Array[] = []
  for await (const chunk of flight) chunks.push(chunk)
  assert.deepEqual(chunks, [Uint8Array.of(42)])
  await assert.rejects(
    loadPublishedRscEntry(file, { service, entryId: 'missing' }),
    /Expected an RSC artifact providing docs\/missing/u,
  )
  await writeRscPublication(file, { service: 'other', directory })
  await assert.rejects(
    loadPublishedRscEntry(file, { service: 'other', entryId }),
    /Expected an RSC artifact for other\/build-1/u,
  )
})

test('a view provider mounts both artifact methods privately for its own lifetime', async t => {
  const root = await mkdtemp(join(tmpdir(), '9z-rsc-provider-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = pathToFileURL(join(root, 'rsc-publication.json'))
  const service = 'docs'
  const target = { moduleId: service, buildId: 'build-1' }
  await writeFixture(join(root, 'rsc/build-1'), service, target.buildId)
  await writeRscPublication(file, { service, directory: 'rsc/build-1' })
  const app = new Context()
  t.after(() => app.fiber.dispose())
  const provider = app.plugin({
    async apply(ctx: Context) {
      const view = await loadPublishedRscProvider(file, { service }, entry => entry('page'))
      ctx.provide('docsView', view)
    },
  })
  await provider.await()
  const controllers = app.plugin(publicHOMControllers({ directory: root, inject: ['docsView'] }))
  await controllers.await()
  const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods: app.microControllers })
  const client = await RpcPeer.connect(server.address)
  try {
    assert.deepEqual(decodeJson(await client.request(publicHOMMethodsOperation)), [])
    assert.partialDeepStrictEqual(decodeJson(await client.request('rsc.artifact.describe')), target)
    const chunks = []
    for await (const chunk of client.stream('rsc.artifact.pull', encodeJson(target))) chunks.push(chunk)
    assert.partialDeepStrictEqual(decodeJson(chunks[0]), target)
    assert.equal(Buffer.concat(chunks.slice(1)).toString(), rendererSource)
  } finally {
    await client.close()
    await server.close()
  }

  await provider.dispose()
  assert.equal(app.get('microControllers'), undefined)
  await controllers.dispose()
  await app.plugin(publicHOMControllers({ directory: root })).await()
  assert.deepEqual(
    app.microControllers.map(method => method.name),
    [publicHOMMethodsOperation],
  )
})

test('all entries of a running renderer stay bound to one publication until the next load', async t => {
  const root = await mkdtemp(join(tmpdir(), '9z-rsc-entries-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = pathToFileURL(join(root, 'rsc-publication.json'))
  const service = 'docs'
  const publish = async (buildId: string) => {
    const directory = `rsc/${buildId}`
    await writeFixture(join(root, directory), service, buildId)
    await writeRscPublication(file, { service, directory })
  }
  await publish('build-1')
  const load = () => loadPublishedRscProvider(file, { service }, entry => entry)
  const entry = await load()
  const page = entry('page')
  await publish('build-2')
  const error = entry('error')
  assert.equal(error.render, page.render)
  assert.deepEqual(error.target, { moduleId: service, buildId: 'build-1', entryId: 'error' })
  assert.throws(() => entry('missing'), /Expected an RSC artifact providing docs\/missing/u)
  const upgraded = await load()
  assert.equal(upgraded('page').target.buildId, 'build-2')
})

test('loading and packing reject artifacts whose identity differs from the publication', async t => {
  const root = await mkdtemp(join(tmpdir(), '9z-rsc-bad-deploy-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = pathToFileURL(join(root, 'rsc-publication.json'))
  const source = join(root, 'rsc', 'build-1')
  await writeRscPublication(file, { service: 'docs', directory: 'rsc/build-1' })

  for (const [moduleId, buildId] of [
    ['docs', 'build-2'],
    ['other', 'build-1'],
  ]) {
    await writeFixture(source, moduleId, buildId)
    await assert.rejects(loadPublishedRscEntry(file, { service: 'docs', entryId: 'page' }), /Expected an RSC artifact/u)
    await assert.rejects(prepareRscPublicationPack(file, 'docs'), /Expected an RSC artifact for docs\/build-1/u)
  }
  assert.deepEqual(await readdir(join(root, 'rsc')), ['build-1'])
  assert.deepEqual((await readdir(root)).sort(), ['rsc', 'rsc-publication.json'])
})
