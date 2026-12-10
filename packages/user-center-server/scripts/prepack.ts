import { randomUUID } from 'node:crypto'
import { rename, rm, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { readPublication, publicationFile } from '../dist/views/rsc-publication.js'

const { directory } = await readPublication()
const artifactPath = fileURLToPath(new URL(directory, publicationFile))
await openRscArtifact(artifactPath)

const npmignore = new URL('rsc/.npmignore', publicationFile)
const temporary = new URL(`.npmignore-${randomUUID()}.tmp`, npmignore)
try {
  await writeFile(temporary, `/*\n!/${basename(artifactPath)}/\n`, { flag: 'wx' })
  await rename(temporary, npmignore)
} finally {
  await rm(temporary, { force: true })
}
