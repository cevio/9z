import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('Gateway tarball contains only the mounted RSC builds', t => {
  const packageRoot = fileURLToPath(new URL('../', import.meta.url))
  const dist = join(packageRoot, 'dist')
  const mounts: { directory: string }[] = JSON.parse(readFileSync(join(dist, 'rsc-mounts.json'), 'utf8'))
  assert.ok(mounts.length)

  const output = mkdtempSync(join(tmpdir(), '9z-gateway-pack-'))
  t.after(() => rmSync(output, { recursive: true, force: true }))
  const historicalBuild = mkdtempSync(join(dist, dirname(mounts[0].directory), 'old-pack-test-'))
  t.after(() => rmSync(historicalBuild, { recursive: true, force: true }))
  const historicalManifest = join(historicalBuild, 'rsc-manifest.json')
  writeFileSync(historicalManifest, '{}\n')

  const tarball = join(output, 'gateway.tgz')
  execFileSync('pnpm', ['pack', '--out', tarball], { cwd: packageRoot, timeout: 15_000 })
  const files = execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' }).trim().split('\n')
  const developmentFiles = files.filter(file =>
    /^package\/(?:AGENTS\.md$|(?:scripts|src|test)\/|tsconfig[^/]*\.json$)/u.test(file),
  )
  assert.deepEqual(developmentFiles, [])
  assert.deepEqual(
    files.filter(file => file.endsWith('.d.ts')),
    ['package/dist/app.d.ts'],
  )
  assert.ok(!files.includes('package/dist/views/browser.js'))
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
