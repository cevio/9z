import { randomUUID } from 'node:crypto'
import { copyFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { writeRscPublication } from '@9z/rsc-shared'
import { buildTailwind } from '@9z/ui-shared/build-tailwind'
import { buildRscModule } from '@ainess/rsc-build'
import { userCenter } from '@9z/user-center-shared'
import { accountEntryId, adminUsersEntryId, publicationFile } from '../dist/views/rsc-publication.js'

const buildId = `build-${randomUUID()}`
const directory = `rsc/${buildId}`
const output = new URL(directory, publicationFile)
const root = fileURLToPath(new URL('..', import.meta.url))
const css = new URL('../dist/views/account.css', import.meta.url)
await copyFile(new URL('../src/views/account.css', import.meta.url), css)
await buildTailwind({ root, input: 'src/views/tailwind.css', output: 'dist/views/account-utilities.css' })
await buildTailwind({ root, input: 'src/views/admin-users.css', output: 'dist/views/admin-users-utilities.css' })
await mkdir(new URL('rsc/', publicationFile), { recursive: true })
await buildRscModule({
  root,
  outputDir: fileURLToPath(output),
  moduleId: userCenter,
  buildId,
  entries: {
    [accountEntryId]: { source: fileURLToPath(new URL('../dist/views/page-entry.js', import.meta.url)) },
    [adminUsersEntryId]: { source: fileURLToPath(new URL('../dist/views/admin-users-page.js', import.meta.url)) },
  },
})

await writeRscPublication(publicationFile, { service: userCenter, directory })
