import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildTailwind } from '@9z/ui-shared/build-tailwind'

test('Tailwind build resolves and runs the consumer CLI with its own paths', async t => {
  const root = await mkdtemp(join(tmpdir(), '9z-tailwind-build-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const cli = join(root, 'node_modules', '@tailwindcss', 'cli')
  await mkdir(cli, { recursive: true })
  await writeFile(
    join(cli, 'package.json'),
    JSON.stringify({ exports: { './package.json': './package.json' }, bin: { tailwindcss: './bin.cjs' } }),
  )
  await writeFile(
    join(cli, 'bin.cjs'),
    `const { writeFileSync } = require('node:fs')
const args = process.argv.slice(2)
writeFileSync(args[3], JSON.stringify(args))`,
  )
  await buildTailwind({ root, input: 'src/styles.css', output: 'dist/views/styles.css' })
  const args = JSON.parse(await readFile(join(root, 'dist/views/styles.css'), 'utf8'))
  assert.deepEqual(args, ['--input', 'src/styles.css', '--output', 'dist/views/styles.css', '--minify'])
})
