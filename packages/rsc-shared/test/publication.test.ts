import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { loadPublishedRscEntry, readRscPublication, writeRscPublication } from '@9z/rsc-shared'
import { RSC_FLIGHT_RUNTIME } from '@ainess/rsc/manifest'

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
  const entry = 'server.mjs'
  const source = 'export async function* render() { yield Uint8Array.of(42) }'
  await mkdir(join(root, directory), { recursive: true })
  await writeFile(join(root, directory, entry), source)
  await writeFile(
    join(root, directory, 'rsc-manifest.json'),
    JSON.stringify({
      version: 1,
      moduleId: service,
      buildId,
      runtime: RSC_FLIGHT_RUNTIME,
      entries: [entryId],
      targets: { server: entry },
      files: [
        { path: entry, size: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') },
      ],
    }),
  )
  await writeRscPublication(file, { service, directory })

  const { target, render } = await loadPublishedRscEntry(file, { service, entryId })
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
    /Expected an RSC artifact providing other\/page/u,
  )
})
