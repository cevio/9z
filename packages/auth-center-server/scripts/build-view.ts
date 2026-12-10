import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { buildTailwind } from '@9z/ui-shared/build-tailwind'
import { buildRscModule } from '@ainess/rsc-build'
import { authCenter } from '../dist/protocol/authorization-protocol.js'
import { continuationEntryId, publicationFile } from '../dist/views/rsc-publication.js'

const buildId = `build-${randomUUID()}`
const directory = `rsc/${buildId}`
const output = new URL(directory, publicationFile)
const root = fileURLToPath(new URL('..', import.meta.url))
await buildTailwind({ root, input: 'src/views/continuation.css', output: 'dist/views/continuation.css' })
await mkdir(new URL('rsc/', publicationFile), { recursive: true })
await buildRscModule({
  root,
  outputDir: fileURLToPath(output),
  moduleId: authCenter,
  buildId,
  entries: {
    [continuationEntryId]: { source: fileURLToPath(new URL('../dist/views/continuation-page.js', import.meta.url)) },
  },
})

const temporary = new URL(`.rsc-publication-${buildId}.tmp`, publicationFile)
try {
  await writeFile(temporary, `${JSON.stringify({ service: authCenter, directory })}\n`, { flag: 'wx' })
  await rename(temporary, publicationFile)
} finally {
  await rm(temporary, { force: true })
}
