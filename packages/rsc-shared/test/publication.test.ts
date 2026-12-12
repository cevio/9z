import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import {
  loadPublishedRscEntries,
  loadPublishedRscEntry,
  prepareRscPublicationPack,
  readRscPublication,
  writeRscPublication,
} from '@9z/rsc-shared'
import { RSC_FLIGHT_RUNTIME } from '@ainess/rsc/manifest'

const execute = promisify(execFile)
const publishScript = fileURLToPath(new URL('../scripts/publish.ts', import.meta.url))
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
  const entry = await loadPublishedRscEntries(file, { service })
  const page = entry('page')
  await publish('build-2')
  const error = entry('error')
  assert.equal(error.render, page.render)
  assert.deepEqual(error.target, { moduleId: service, buildId: 'build-1', entryId: 'error' })
  assert.throws(() => entry('missing'), /Expected an RSC artifact providing docs\/missing/u)
  const upgraded = await loadPublishedRscEntries(file, { service })
  assert.equal(upgraded('page').target.buildId, 'build-2')
})

test('the publish command installs the selected build and preserves an immutable version on retry', async t => {
  const root = await mkdtemp(join(tmpdir(), '9z-rsc-deploy-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = pathToFileURL(join(root, 'rsc-publication.json'))
  const source = join(root, 'rsc', 'build-1')
  const artifactDirectory = join(root, 'published')
  const destination = join(artifactDirectory, 'docs', 'build-1')
  const publish = () => execute(process.execPath, [publishScript, fileURLToPath(file), artifactDirectory])
  await writeFixture(source, 'docs', 'build-1')
  await writeRscPublication(file, { service: 'docs', directory: 'rsc/build-1' })
  const moduleDirectory = join(artifactDirectory, 'docs')
  await mkdir(moduleDirectory, { recursive: true })
  await chmod(moduleDirectory, 0o750)

  const publications = await Promise.all([publish(), publish()])
  assert.deepEqual(
    publications.map(({ stdout }) => stdout.trim()),
    [destination, destination],
  )
  if (process.platform !== 'win32') assert.equal((await stat(destination)).mode & 0o777, 0o750)
  assert.equal(await readFile(join(destination, 'server.mjs'), 'utf8'), rendererSource)
  await publish()
  assert.deepEqual(await readdir(join(artifactDirectory, 'docs')), ['build-1'])

  await writeFixture(source, 'docs', 'build-1', 'export const different = true')
  await assert.rejects(publish(), { stderr: /RSC build already published with a different manifest/u })
  assert.equal(await readFile(join(destination, 'server.mjs'), 'utf8'), rendererSource)
})

test('loading, packing and publishing reject artifacts whose identity differs from the publication', async t => {
  const root = await mkdtemp(join(tmpdir(), '9z-rsc-bad-deploy-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = pathToFileURL(join(root, 'rsc-publication.json'))
  const source = join(root, 'rsc', 'build-1')
  const artifactDirectory = join(root, 'published')
  const publish = () => execute(process.execPath, [publishScript, fileURLToPath(file), artifactDirectory])
  await writeRscPublication(file, { service: 'docs', directory: 'rsc/build-1' })

  for (const [moduleId, buildId] of [
    ['docs', 'build-2'],
    ['other', 'build-1'],
  ]) {
    await writeFixture(source, moduleId, buildId)
    await assert.rejects(loadPublishedRscEntry(file, { service: 'docs', entryId: 'page' }), /Expected an RSC artifact/u)
    await assert.rejects(prepareRscPublicationPack(file, 'docs'), /Expected an RSC artifact for docs\/build-1/u)
    await assert.rejects(publish(), { stderr: /Expected an RSC artifact for docs\/build-1/u })
  }
  assert.deepEqual(await readdir(join(root, 'rsc')), ['build-1'])
  assert.deepEqual((await readdir(root)).sort(), ['rsc', 'rsc-publication.json'])
})
