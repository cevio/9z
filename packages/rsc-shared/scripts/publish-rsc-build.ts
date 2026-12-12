import { chmod, cp, mkdir, stat } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { readRscPublication, rscBuildDirectory } from '@9z/rsc-shared'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { publishDirectory } from '@ainess/rsc-build/publish'

class BuildAlreadyPublished extends Error {}

function isPublicationConflict(error: unknown, destination: string) {
  return (
    error instanceof BuildAlreadyPublished ||
    (error instanceof Error &&
      'dest' in error &&
      error.dest === destination &&
      'code' in error &&
      (error.code === 'EEXIST' || error.code === 'ENOTEMPTY'))
  )
}

export async function publishRscBuild(file: URL, artifactDirectory: string): Promise<string> {
  if (!isAbsolute(artifactDirectory)) throw new TypeError('Expected an absolute RSC artifact directory')
  const { service, directory } = await readRscPublication(file)
  const artifact = await openRscArtifact(fileURLToPath(new URL(directory, file)))
  const { moduleId, buildId } = artifact.manifest
  if (moduleId !== service || directory !== `rsc/${buildId}`) {
    throw new TypeError(`Expected an RSC artifact for ${service}/${directory.slice('rsc/'.length)}`)
  }

  const destination = rscBuildDirectory(artifactDirectory, artifact.manifest)
  try {
    await publishDirectory(
      destination,
      async staging => {
        await cp(artifact.root, staging, { recursive: true })
        const staged = await openRscArtifact(staging)
        if (!isDeepStrictEqual(staged.manifest, artifact.manifest)) {
          throw new Error(`RSC source build changed during publication: ${artifact.root}`)
        }
        const { mode } = await stat(dirname(staging))
        await chmod(staging, mode & 0o777)
      },
      {
        stagingPrefix: '.rsc-publish-',
        prepareParent: parent => mkdir(parent, { recursive: true }),
        outputExists: path => new BuildAlreadyPublished(`RSC build already published: ${path}`),
        cleanupFailed: (failure, cleanup) => new AggregateError([failure, cleanup], 'RSC publication cleanup failed'),
      },
    )
  } catch (error) {
    if (!isPublicationConflict(error, destination)) throw error
    const published = await openRscArtifact(destination)
    if (!isDeepStrictEqual(published.manifest, artifact.manifest)) {
      throw new Error(`RSC build already published with a different manifest: ${destination}`)
    }
  }
  return destination
}
