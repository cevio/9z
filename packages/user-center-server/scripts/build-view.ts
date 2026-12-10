import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { buildTailwind } from '@9z/ui-shared/build-tailwind'
import { buildRscModule } from '@ainess/rsc-build'
import { userCenter } from '../dist/protocol/namespace.js'
import { publicationFile } from '../dist/views/rsc-publication.js'

const buildId = `build-${randomUUID()}`
const directory = `rsc/${buildId}`
const output = new URL(directory, publicationFile)
const root = fileURLToPath(new URL('..', import.meta.url))
const css = new URL('../dist/views/account.css', import.meta.url)
await copyFile(new URL('../src/views/account.css', import.meta.url), css)
await buildTailwind({ root, input: 'src/views/tailwind.css', output: 'dist/views/account-utilities.css' })
await mkdir(new URL('rsc/', publicationFile), { recursive: true })
await buildRscModule({
  root,
  outputDir: fileURLToPath(output),
  moduleId: userCenter,
  buildId,
  entries: { account: { source: fileURLToPath(new URL('../dist/views/page-entry.js', import.meta.url)) } },
})

const temporary = new URL(`.rsc-publication-${buildId}.tmp`, publicationFile)
try {
  await writeFile(temporary, `${JSON.stringify({ service: userCenter, directory })}\n`, { flag: 'wx' })
  await rename(temporary, publicationFile)
} finally {
  await rm(temporary, { force: true })
}
