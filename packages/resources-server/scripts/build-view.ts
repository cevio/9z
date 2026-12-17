import { fileURLToPath } from 'node:url'
import { writeRscPublication } from '@9z/rsc-shared'
import { buildTailwind } from '@9z/ui-shared/build-tailwind'
import { buildRscModule } from '@ainess/rsc-build'
import { resource } from '../dist/protocol/routes.js'
import {
  newResourcesBuildId,
  publicationFile,
  resourceEntry,
  managementEntry,
  homeEntry,
} from '../dist/views/rsc-publication.js'
const root = fileURLToPath(new URL('..', import.meta.url))
const buildId = newResourcesBuildId()
const directory = `rsc/${buildId}`
await buildTailwind({ root, input: 'src/views/tailwind.css', output: 'dist/views/site.css' })
await buildRscModule({
  root,
  moduleId: resource,
  buildId,
  outputDir: fileURLToPath(new URL(directory, publicationFile)),
  entries: {
    [resourceEntry]: { source: fileURLToPath(new URL('../dist/views/directory.js', import.meta.url)) },
    [homeEntry]: { source: fileURLToPath(import.meta.resolve('@9z/home-shared/home-block')) },
    [managementEntry]: { source: fileURLToPath(new URL('../dist/views/management-page.js', import.meta.url)) },
  },
})
await writeRscPublication(publicationFile, { service: resource, directory })
