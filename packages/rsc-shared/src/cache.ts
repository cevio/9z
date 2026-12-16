import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { RpcError, type RpcResponseIterator } from '@ainess/rpc'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { assertRscCompatibility, parseRscManifest, RSC_FLIGHT_RUNTIME, RSC_MANIFEST } from '@ainess/rsc/manifest'
import { type ArtifactDescription, type BuildIdentity, describeManifest } from './artifacts.js'

export async function readCachedBuild(directory: string, target: BuildIdentity, signal: AbortSignal) {
  const artifact = await openRscArtifact(directory, { signal }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT' || error.path !== directory) throw error
  })
  if (!artifact) return
  const { moduleId, buildId, runtime } = artifact.manifest
  if (moduleId !== target.moduleId || buildId !== target.buildId) throw new Error('Unexpected cached RSC build')
  assertRscCompatibility(runtime, RSC_FLIGHT_RUNTIME)
  return artifact
}

async function* readPart(source: RpcResponseIterator, size: number, sha256: string) {
  const hash = createHash('sha256')
  while (size > 0) {
    const { value, done } = await source.next()
    if (done || !value.length || value.length > size) throw new RpcError('INTERNAL', 'Invalid RSC transfer length')
    hash.update(value)
    size -= value.length
    yield value
  }
  if (hash.digest('hex') !== sha256) throw new RpcError('INTERNAL', 'RSC transfer SHA-256 mismatch')
}

async function receive(staging: string, meta: ArtifactDescription, source: RpcResponseIterator, signal: AbortSignal) {
  const options = { flag: 'wx', signal }
  const path = join(staging, RSC_MANIFEST)
  await writeFile(path, readPart(source, meta.manifestSize, meta.sha256), options)
  const manifest = parseRscManifest(JSON.parse(await readFile(path, { encoding: 'utf8', signal })))
  const canonical = describeManifest(manifest).meta
  if (
    canonical.sha256 !== meta.sha256 ||
    manifest.moduleId !== meta.moduleId ||
    manifest.buildId !== meta.buildId ||
    canonical.size !== meta.size
  ) {
    throw new RpcError('INTERNAL', 'RSC manifest does not match the advertised build')
  }
  assertRscCompatibility(manifest.runtime, RSC_FLIGHT_RUNTIME)
  for (const file of manifest.files) {
    const destination = join(staging, file.path)
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, readPart(source, file.size, file.sha256), options)
  }
  if (!(await source.next()).done) throw new RpcError('INTERNAL', 'Unexpected trailing RSC bytes')
}

export async function cacheBuild(
  directory: string,
  meta: ArtifactDescription,
  source: RpcResponseIterator,
  signal: AbortSignal,
) {
  const parent = dirname(directory)
  await mkdir(parent, { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(join(parent, '.pull-'))
  try {
    await receive(staging, meta, source, signal)
    signal.throwIfAborted()
    // Only a complete, non-empty sibling directory can win the concurrent rename.
    await rename(staging, directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST' && error.code !== 'ENOTEMPTY') throw error
    })
    const artifact = await readCachedBuild(directory, meta, signal)
    if (!artifact || describeManifest(artifact.manifest).meta.sha256 !== meta.sha256) {
      throw new Error('An RSC build with a different manifest already exists')
    }
    return artifact
  } finally {
    await rm(staging, { force: true, recursive: true })
  }
}
