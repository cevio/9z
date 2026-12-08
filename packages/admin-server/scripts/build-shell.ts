import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { adminNavigationService } from '@9z/admin-shared'
import { buildRscModule } from '@ainess/rsc-build'
import { isRscIdentifier } from '@ainess/rsc/manifest'
import { rscPublicationFile } from '../dist/views/rsc-publication.js'

const explicitId = process.argv[2]
const buildId = explicitId ?? `build-${randomUUID()}`
if (!isRscIdentifier(buildId)) throw new TypeError('Expected a control RSC build ID')

const directory = `rsc/${buildId}`
const outputDir =
  explicitId === undefined
    ? fileURLToPath(new URL(directory, rscPublicationFile))
    : resolve(process.argv[3] ?? `dist/${directory}`)
await mkdir(dirname(outputDir), { recursive: true })
await buildRscModule({
  root: fileURLToPath(new URL('..', import.meta.url)),
  outputDir,
  moduleId: adminNavigationService,
  buildId,
  entries: { shell: { source: fileURLToPath(new URL('../dist/views/control-shell.js', import.meta.url)) } },
})

if (explicitId === undefined) {
  const temporary = new URL(`.rsc-publication-${buildId}.tmp`, rscPublicationFile)
  await writeFile(temporary, `${JSON.stringify({ service: adminNavigationService, directory })}\n`, { flag: 'wx' })
  try {
    await rename(temporary, rscPublicationFile)
  } finally {
    await rm(temporary, { force: true })
  }
}

console.log(outputDir)
