import { fileURLToPath } from 'node:url'
import { writeRscPublication } from '@9z/rsc-shared'
import { buildTailwind } from '@9z/ui-shared/build-tailwind'
import { buildRscModule } from '@ainess/rsc-build'
import { blog } from '../dist/protocol/routes.js'
import {
  latestPostsEntry,
  linesEntry,
  manageEntry,
  newBlogBuildId,
  publicationFile,
} from '../dist/views/rsc-publication.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const buildId = newBlogBuildId()
const directory = `rsc/${buildId}`
await buildTailwind({ root, input: 'src/views/tailwind.css', output: 'dist/views/blog.css' })
await buildRscModule({
  root,
  moduleId: blog,
  buildId,
  outputDir: fileURLToPath(new URL(directory, publicationFile)),
  entries: {
    [linesEntry]: { source: fileURLToPath(new URL('../dist/views/lines.js', import.meta.url)) },
    [manageEntry]: { source: fileURLToPath(new URL('../dist/views/manage.js', import.meta.url)) },
    [latestPostsEntry]: { source: fileURLToPath(new URL('../dist/views/latest-posts.js', import.meta.url)) },
  },
})
await writeRscPublication(publicationFile, { service: blog, directory })
