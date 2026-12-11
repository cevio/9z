import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

function mountFixture(t: TestContext) {
  const fixture = mkdtempSync(join(tmpdir(), '9z-gateway-rsc-mounts-'))
  t.after(() => rmSync(fixture, { recursive: true, force: true }))
  writeFileSync(join(fixture, 'package.json'), '{"type":"module"}\n')
  symlinkSync(fileURLToPath(new URL('../node_modules', import.meta.url)), join(fixture, 'node_modules'), 'dir')
  for (const file of ['scripts/build-rsc-mounts.ts', 'dist/views/rsc-mounts.js']) {
    const destination = join(fixture, file)
    mkdirSync(dirname(destination), { recursive: true })
    copyFileSync(new URL(`../${file}`, import.meta.url), destination)
  }
  return fixture
}

test('Gateway assembles only the RSC publications selected by its caller', t => {
  const fixture = mountFixture(t)
  const publication = new URL('../../admin-server/dist/rsc-publication.json', import.meta.url)
  const { service, directory: source } = JSON.parse(readFileSync(publication, 'utf8')) as {
    service: string
    directory: string
  }
  const manifest = readFileSync(new URL(`${source}/rsc-manifest.json`, publication), 'utf8')
  const { moduleId, buildId } = JSON.parse(manifest) as { moduleId: string; buildId: string }
  const directory = `rsc/${moduleId}/${buildId}`

  execFileSync(process.execPath, ['scripts/build-rsc-mounts.ts', fileURLToPath(publication)], {
    cwd: fixture,
    timeout: 15_000,
  })

  assert.deepEqual(JSON.parse(readFileSync(join(fixture, 'dist/rsc-mounts.json'), 'utf8')), [{ service, directory }])
  assert.equal(readFileSync(join(fixture, 'dist', directory, 'rsc-manifest.json'), 'utf8'), manifest)
})

test('Gateway rejects a mounted directory in a provider RSC publication', t => {
  const fixture = mountFixture(t)
  const publication = new URL('../../admin-server/dist/rsc-publication.json', import.meta.url)
  const { service, directory } = JSON.parse(readFileSync(publication, 'utf8')) as { service: string; directory: string }
  const nested = `rsc/provider/${directory.slice('rsc/'.length)}`
  cpSync(new URL(directory, publication), join(fixture, nested), { recursive: true })
  const manifest = join(fixture, 'rsc-publication.json')
  writeFileSync(manifest, JSON.stringify({ service, directory: nested }))

  assert.throws(
    () =>
      execFileSync(process.execPath, ['scripts/build-rsc-mounts.ts', manifest], {
        cwd: fixture,
        encoding: 'utf8',
        timeout: 15_000,
        stdio: 'pipe',
      }),
    { stderr: /Expected a published RSC build directory/u },
  )
})

test('Gateway tarball contains only the mounted RSC builds', t => {
  const packageRoot = fileURLToPath(new URL('../', import.meta.url))
  const dist = join(packageRoot, 'dist')
  const mounts: { service: string; directory: string }[] = JSON.parse(
    readFileSync(join(dist, 'rsc-mounts.json'), 'utf8'),
  )
  assert.ok(
    mounts.some(mount => mount.service === 'gateway'),
    'The home build is mounted in the Gateway tarball',
  )

  const output = mkdtempSync(join(tmpdir(), '9z-gateway-pack-'))
  t.after(() => rmSync(output, { recursive: true, force: true }))
  const historicalBuild = mkdtempSync(join(dist, dirname(mounts[0].directory), 'old-pack-test-'))
  t.after(() => rmSync(historicalBuild, { recursive: true, force: true }))
  const historicalManifest = join(historicalBuild, 'rsc-manifest.json')
  writeFileSync(historicalManifest, '{}\n')

  const tarball = join(output, 'gateway.tgz')
  execFileSync('pnpm', ['pack', '--out', tarball], { cwd: packageRoot, timeout: 15_000 })
  const files = execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' }).trim().split('\n')
  const { dependencies, optionalDependencies, peerDependencies } = JSON.parse(
    execFileSync('tar', ['-xOzf', tarball, 'package/package.json'], { encoding: 'utf8' }),
  )
  const runtimeDependencies = Object.keys({ ...dependencies, ...optionalDependencies, ...peerDependencies })
  assert.deepEqual(
    runtimeDependencies.filter(name => /^@9z\/(?:admin|auth-center|user-center)-/u.test(name)),
    [],
  )
  const developmentFiles = files.filter(file =>
    /^package\/(?:AGENTS\.md$|(?:scripts|src|test)\/|tsconfig[^/]*\.json$)/u.test(file),
  )
  assert.deepEqual(developmentFiles, [])
  assert.deepEqual(
    files.filter(file => file.endsWith('.d.ts')),
    ['package/dist/app.d.ts'],
  )
  assert.ok(!files.includes('package/dist/views/browser.js'))
  assert.ok(files.includes('package/dist/ainess.config.js'))
  assert.ok(files.includes('package/dist/controllers/index.rsc.js'))
  assert.ok(!files.includes('package/dist/views/site-layouts.js'))
  assert.ok(files.includes('package/dist/browser/entry.mjs'))
  assert.ok(files.includes('package/dist/browser/home.css'))
  const rscFiles = files.filter(file => file.startsWith('package/dist/rsc/'))
  assert.ok(files.includes('package/dist/rsc-mounts.json'))
  for (const { directory } of mounts) {
    assert.ok(rscFiles.includes(`package/dist/${directory}/rsc-manifest.json`))
    assert.ok(rscFiles.includes(`package/dist/${directory}/server.mjs`))
  }
  const unexpected = rscFiles.filter(
    file => !mounts.some(({ directory }) => file.startsWith(`package/dist/${directory}/`)),
  )
  assert.deepEqual(unexpected, [])
  assert.equal(readFileSync(historicalManifest, 'utf8'), '{}\n')
})
