import { randomUUID } from 'node:crypto'
import { rename, rm, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { readRscPublication, rscPublicationFile } from '../dist/views/rsc-publication.js'

const { directory } = await readRscPublication()
const artifactPath = fileURLToPath(new URL(directory, rscPublicationFile))
await openRscArtifact(artifactPath)

const npmignore = new URL('rsc/.npmignore', rscPublicationFile)
const temporary = new URL(`.npmignore-${randomUUID()}.tmp`, npmignore)
try {
  await writeFile(temporary, `/*\n!/${basename(artifactPath)}/\n`, { flag: 'wx' })
  await rename(temporary, npmignore)
} finally {
  await rm(temporary, { force: true })
}
