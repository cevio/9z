import { fileURLToPath } from 'node:url'
import { writeRscPublication } from '@9z/rsc-shared'
import { buildTailwind } from '@9z/ui-shared/build-tailwind'
import { buildRscModule } from '@ainess/rsc-build'
import { media } from '../dist/protocol/routes.js'
import {
  newMediaBuildId,
  publicationFile,
  mediaEntry,
  managementEntry,
  homeEntry,
} from '../dist/views/rsc-publication.js'
const root = fileURLToPath(new URL('..', import.meta.url))
const buildId = newMediaBuildId()
const directory = `rsc/${buildId}`
await buildTailwind({ root, input: 'src/views/tailwind.css', output: 'dist/views/site.css' })
await buildRscModule({
  root,
  moduleId: media,
  buildId,
  outputDir: fileURLToPath(new URL(directory, publicationFile)),
  entries: {
    [mediaEntry]: { source: fileURLToPath(new URL('../dist/views/library-page.js', import.meta.url)) },
    [homeEntry]: { source: fileURLToPath(import.meta.resolve('@9z/home-shared/home-block')) },
    [managementEntry]: { source: fileURLToPath(new URL('../dist/views/management-page.js', import.meta.url)) },
  },
})
await writeRscPublication(publicationFile, { service: media, directory })
