import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readRscPublication } from '@9z/rsc-shared'

test('Gateway tarball contains only its published RSC home build', async t => {
  const packageRoot = fileURLToPath(new URL('../', import.meta.url))
  const dist = join(packageRoot, 'dist')
  const publication = await readRscPublication(join(dist, 'home-publication.json'), { service: 'gateway' })

  const output = mkdtempSync(join(tmpdir(), '9z-gateway-pack-'))
  t.after(() => rmSync(output, { recursive: true, force: true }))
  const historicalBuild = mkdtempSync(join(dist, 'rsc', 'old-pack-test-'))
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
  assert.ok(files.includes('package/dist/views/home-publication.js'))
  assert.ok(!files.includes('package/dist/views/site-layouts.js'))
  assert.ok(files.includes('package/dist/browser/entry.mjs'))
  assert.ok(files.includes('package/dist/browser/home.css'))
  assert.ok(files.includes('package/dist/home-publication.json'))
  assert.ok(!files.includes('package/dist/rsc-mounts.json'))
  const rscFiles = files.filter(file => file.startsWith('package/dist/rsc/'))
  const home = `package/dist/${publication.directory}/`
  assert.ok(rscFiles.includes(`${home}rsc-manifest.json`))
  assert.ok(rscFiles.includes(`${home}server.mjs`))
  assert.deepEqual(
    rscFiles.filter(file => !file.startsWith(home)),
    [],
  )
  assert.equal(readFileSync(historicalManifest, 'utf8'), '{}\n')
})
