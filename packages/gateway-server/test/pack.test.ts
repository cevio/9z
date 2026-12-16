import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readRscPublication } from '@9z/rsc-shared'

test('Gateway React entry points reuse the shared browser runtime', async () => {
  const browser = new URL('../dist/browser/', import.meta.url)
  const runtime = await import(new URL('runtime.js', browser).href)
  for (const [file, shared] of [
    ['react.js', runtime.React],
    ['react-dom.js', runtime.ReactDOM],
    ['react-dom-client.js', runtime.ReactDOMClient],
  ]) {
    const entry = await import(new URL(file, browser).href)
    assert.equal(entry.default, shared)
    for (const name of Object.keys(entry)) {
      if (name !== 'default') assert.equal(entry[name], shared[name])
    }
  }
})

test('Gateway browser bundles eliminate the React DOM development branch', () => {
  const browser = new URL('../dist/browser/', import.meta.url)
  for (const file of readdirSync(browser)) {
    if (!file.endsWith('.js')) continue
    const script = readFileSync(new URL(file, browser), 'utf8')
    // React DevTools checks for this marker in React DOM's dead code probe.
    assert.ok(!/throw new Error\(["']\^_\^["']\)/u.test(script), `${file} failed React DOM's dead code check`)
  }
})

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
  const { exports, dependencies, optionalDependencies, peerDependencies } = JSON.parse(
    execFileSync('tar', ['-xOzf', tarball, 'package/package.json'], { encoding: 'utf8' }),
  )
  const workspace = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'))
  assert.deepEqual(exports, { '.': workspace.exports['.'] })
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
  assert.ok(files.includes('package/dist/browser/entry.js'))
  assert.ok(files.includes('package/dist/browser/runtime.js'))
  assert.ok(!files.includes('package/dist/browser/home.css'))
  assert.ok(files.includes('package/dist/home-publication.json'))
  assert.ok(!files.includes('package/dist/rsc-mounts.json'))
  const rscFiles = files.filter(file => file.startsWith('package/dist/rsc/'))
  const home = `package/dist/${publication.directory}/`
  assert.ok(rscFiles.includes(`${home}rsc-manifest.json`))
  const manifest = JSON.parse(readFileSync(join(dist, publication.directory, 'rsc-manifest.json'), 'utf8'))
  assert.ok(manifest.styles.length > 0)
  for (const style of manifest.styles) assert.ok(rscFiles.includes(home + style))
  assert.ok(rscFiles.includes(`${home}server.mjs`))
  assert.deepEqual(
    rscFiles.filter(file => !file.startsWith(home)),
    [],
  )
  assert.equal(readFileSync(historicalManifest, 'utf8'), '{}\n')
})
