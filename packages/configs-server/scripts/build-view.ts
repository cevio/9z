import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { configsService } from '@9z/configs-shared'
import { writeRscPublication } from '@9z/rsc-shared'
import { buildTailwind } from '@9z/ui-shared/build-tailwind'
import { buildRscModule } from '@ainess/rsc-build'
import { publicationFile, settingsEntry } from '../dist/views/rsc-publication.js'
const root = fileURLToPath(new URL('..', import.meta.url))
const buildId = `build-${randomUUID()}`
const directory = `rsc/${buildId}`
await buildTailwind({ root, input: 'src/views/tailwind.css', output: 'dist/views/settings.css' })
await buildRscModule({
  root,
  moduleId: configsService,
  buildId,
  outputDir: fileURLToPath(new URL(directory, publicationFile)),
  entries: { [settingsEntry]: { source: fileURLToPath(new URL('../dist/views/settings.js', import.meta.url)) } },
})
await writeRscPublication(publicationFile, { service: configsService, directory })
