import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const packageDirectory = fileURLToPath(new URL('../', import.meta.url))

test('Admin packs only the RSC build referenced by its publication', async t => {
  const output = await mkdtemp(join(tmpdir(), '9z-admin-pack-'))
  t.after(() => rm(output, { recursive: true, force: true }))
  const historical = await mkdtemp(join(packageDirectory, 'dist/rsc/pack-historical-'))
  t.after(() => rm(historical, { recursive: true, force: true }))

  const marker = join(historical, 'rsc-manifest.json')
  const markerContents = '{"buildId":"unreferenced-test-build"}\n'
  await writeFile(marker, markerContents)
  const publicationContents = await readFile(join(packageDirectory, 'dist/rsc-publication.json'), 'utf8')
  const publication: { directory: string } = JSON.parse(publicationContents)
  const outsideRsc = await mkdtemp(join(packageDirectory, 'dist/pack-shell-test-'))
  t.after(() => rm(outsideRsc, { recursive: true, force: true }))
  const unreferencedArtifact = join(outsideRsc, 'shell')
  const currentArtifact = join(packageDirectory, 'dist', publication.directory)
  await cp(currentArtifact, unreferencedArtifact, { recursive: true })
  const artifactManifest = 'rsc-manifest.json'
  const currentManifest = await readFile(join(currentArtifact, artifactManifest), 'utf8')
  const archive = join(output, 'admin.tgz')

  await run('pnpm', ['pack', '--silent', '--out', archive], { cwd: packageDirectory })
  assert.equal(await readFile(marker, 'utf8'), markerContents)
  assert.equal(await readFile(join(unreferencedArtifact, artifactManifest), 'utf8'), currentManifest)

  const { stdout } = await run('tar', ['-tzf', archive])
  const files = stdout.split('\n')
  const artifacts = files.filter(path => path.startsWith('package/dist/rsc/') && !path.endsWith('/'))
  const currentPrefix = `package/dist/${publication.directory}/`
  assert.deepEqual(
    files.filter(path => path.startsWith('package/dist/') && path.endsWith(`/${artifactManifest}`)),
    [`${currentPrefix}${artifactManifest}`],
  )
  assert.ok(
    !artifacts.includes(`package/dist/rsc/${basename(historical)}/rsc-manifest.json`),
    'The unreferenced RSC fixture was packed',
  )
  assert.deepEqual(
    artifacts.filter(path => !path.startsWith(currentPrefix)),
    [],
  )

  const packagedPublication = await run('tar', ['-xOf', archive, 'package/dist/rsc-publication.json'])
  assert.equal(packagedPublication.stdout, publicationContents)
})
