import { execFile } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

export async function buildTailwind({ root, input, output }: { root: string; input: string; output: string }) {
  const require = createRequire(join(root, 'package.json'))
  const manifestPath = require.resolve('@tailwindcss/cli/package.json')
  const manifest = require(manifestPath) as { bin: { tailwindcss: string } }
  const cli = resolve(dirname(manifestPath), manifest.bin.tailwindcss)

  await mkdir(dirname(resolve(root, output)), { recursive: true })
  await run(process.execPath, [cli, '--input', input, '--output', output, '--minify'], { cwd: root })
}
