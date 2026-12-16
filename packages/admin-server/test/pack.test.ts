import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { parseRscManifest } from '@ainess/rsc/manifest'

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
  const { styles } = parseRscManifest(JSON.parse(currentManifest))
  assert.ok(styles?.length, 'The control shell needs a published stylesheet')
  const archive = join(output, 'admin.tgz')

  await run('pnpm', ['pack', '--silent', '--out', archive], { cwd: packageDirectory })
  assert.equal(await readFile(marker, 'utf8'), markerContents)
  assert.equal(await readFile(join(unreferencedArtifact, artifactManifest), 'utf8'), currentManifest)

  const { stdout } = await run('tar', ['-tzf', archive])
  const files = stdout.split('\n')
  const developmentFiles = files.filter(file =>
    /^package\/(?:AGENTS\.md$|(?:scripts|src|test)\/|tsconfig[^/]*\.json$)/u.test(file),
  )
  assert.deepEqual(developmentFiles, [])
  assert.deepEqual(files.filter(file => file.endsWith('.d.ts')).sort(), [
    'package/dist/app.d.ts',
    'package/dist/index.d.ts',
    'package/dist/views/admin-pagination.d.ts',
    'package/dist/views/control-shell.d.ts',
  ])
  assert.ok(files.includes('package/dist/views/navigation-links.js'))
  assert.ok(files.includes('package/dist/controllers/overview.rsc.js'))
  assert.ok(files.includes('package/dist/http/admin-page-access.js'))
  assert.ok(files.includes('package/dist/http/admin-page-error.js'))
  assert.ok(files.includes('package/dist/controllers/overview.rpc.js'))
  assert.ok(!files.includes('package/dist/controllers/rsc/render.rpc.js'))
  assert.ok(files.includes('package/dist/controllers/navigation/list.rpc.js'))
  assert.ok(files.includes('package/dist/controllers/navigation/publish.rpc.js'))
  assert.ok(!files.some(file => file.startsWith('package/dist/controllers/~/')))
  assert.ok(!files.includes('package/dist/controllers/view/resolve.rpc.js'))
  for (const file of [
    'admin-pagination.js',
    'control-layout.js',
    'control-shell.js',
    'control-navigation.js',
    'control-navigation.css',
  ]) {
    assert.ok(files.includes(`package/dist/views/${file}`), file)
  }
  const packedMetadata = await run('tar', ['-xOf', archive, 'package/package.json'])
  assert.deepEqual(JSON.parse(packedMetadata.stdout).exports['./layout'], {
    types: './dist/views/control-shell.d.ts',
    default: './dist/views/control-shell.js',
  })
  const artifacts = files.filter(path => path.startsWith('package/dist/rsc/') && !path.endsWith('/'))
  const currentPrefix = `package/dist/${publication.directory}/`
  for (const style of styles) assert.ok(artifacts.includes(`${currentPrefix}${style}`), style)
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
  const packedManifest = await run('tar', ['-xOf', archive, `${currentPrefix}${artifactManifest}`])
  assert.ok(
    parseRscManifest(JSON.parse(packedManifest.stdout)).entries.includes('page-error'),
    'The Admin RSC publication must contain the page error entry',
  )
})
