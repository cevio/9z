import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { frontNavigationService } from '@9z/gateway-shared'
import { writeRscPublication } from '@9z/rsc-shared'
import { buildRscModule } from '@ainess/rsc-build'
import { homeEntryId, homePublicationFile } from '../dist/views/home-publication.js'

const buildId = `build-${randomUUID()}`
const directory = `rsc/${buildId}`
const outputDir = fileURLToPath(new URL(directory, homePublicationFile))
await mkdir(dirname(outputDir), { recursive: true })
await buildRscModule({
  root: fileURLToPath(new URL('..', import.meta.url)),
  outputDir,
  moduleId: frontNavigationService,
  buildId,
  entries: { [homeEntryId]: { source: fileURLToPath(new URL('../dist/views/home-page.js', import.meta.url)) } },
})
await writeRscPublication(homePublicationFile, { service: frontNavigationService, directory })
