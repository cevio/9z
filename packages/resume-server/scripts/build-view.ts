import { cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { writeRscPublication } from '@9z/rsc-shared'
import { buildTailwind } from '@9z/ui-shared/build-tailwind'
import { buildRscModule } from '@ainess/rsc-build'
import { resume } from '../dist/protocol/routes.js'
import { newResumeBuildId, publicationFile, resumeEntry } from '../dist/views/rsc-publication.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const buildId = newResumeBuildId()
const directory = `rsc/${buildId}`
await cp('src/pdf/fonts', 'dist/pdf/fonts', { recursive: true })
await buildTailwind({ root, input: 'src/views/tailwind.css', output: 'dist/views/resume.css' })
await buildRscModule({
  root,
  moduleId: resume,
  buildId,
  outputDir: fileURLToPath(new URL(directory, publicationFile)),
  entries: { [resumeEntry]: { source: fileURLToPath(new URL('../dist/views/page.js', import.meta.url)) } },
})
await writeRscPublication(publicationFile, { service: resume, directory })
