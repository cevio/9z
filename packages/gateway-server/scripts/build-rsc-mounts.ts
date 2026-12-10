import { deepStrictEqual } from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { cp, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readRscPublication } from '@9z/rsc-shared'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { publishDirectory } from '@ainess/rsc-build/publish'
import { rscMountsFile } from '../dist/views/rsc-mounts.js'

const publications = process.argv.slice(2).map(path => resolve(path))
if (!publications.length) throw new TypeError('Pass the RSC publication manifest paths to mount')

const destinationRoot = dirname(fileURLToPath(rscMountsFile))

const mounts = await Promise.all(
  publications.map(async publication => {
    const { service, directory: source } = await readRscPublication(publication)
    const artifact = await openRscArtifact(resolve(dirname(publication), source))
    const { moduleId, buildId } = artifact.manifest
    const directory = `rsc/${moduleId}/${buildId}`
    const destination = resolve(destinationRoot, directory)

    if (lstatSync(destination, { throwIfNoEntry: false })) {
      deepStrictEqual((await openRscArtifact(destination)).manifest, artifact.manifest)
    } else {
      await publishDirectory(
        destination,
        async staging => {
          await cp(artifact.root, staging, { recursive: true })
          await openRscArtifact(staging)
        },
        {
          stagingPrefix: '.rsc-copy-',
          prepareParent: parent => mkdir(parent, { recursive: true }),
          outputExists: path => new Error(`RSC mount artifact already exists: ${path}`),
          cleanupFailed: (failure, cleanup) =>
            new AggregateError([failure, cleanup], 'RSC mount artifact cleanup failed'),
        },
      )
    }
    return { service, directory }
  }),
)

const staging = new URL(`./.rsc-mounts-${randomUUID()}.json`, rscMountsFile)
try {
  await writeFile(staging, `${JSON.stringify(mounts, null, 2)}\n`, { flag: 'wx' })
  await rename(staging, rscMountsFile)
} finally {
  await rm(staging, { force: true })
}
