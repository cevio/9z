import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { provideInternalMethods } from '@9z/gateway-shared'
import { namespaceSchema } from '@9z/gateway-shared/protocol'
import type { RscRenderer, RscTarget } from '@ainess/rsc'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { isRscIdentifier, type RscManifest } from '@ainess/rsc/manifest'
import { loadRscRenderer } from '@ainess/rsc/modules'
import { z } from 'zod'
import { rscArtifactMethods } from './artifacts.js'

const root = 'rsc/'
const publicationSchema = z.strictObject({
  service: namespaceSchema,
  directory: z
    .string()
    .refine(
      path => path.startsWith(root) && isRscIdentifier(path.slice(root.length)),
      'Expected a published RSC build directory',
    ),
})

type Publication = z.infer<typeof publicationSchema>
type PublicationOptions = { service?: string; signal?: AbortSignal }

export async function readRscPublication(
  file: URL | string,
  { service, signal }: PublicationOptions = {},
): Promise<Publication> {
  const publication = publicationSchema.parse(JSON.parse(await readFile(file, { encoding: 'utf8', signal })))
  if (service !== undefined && service !== publication.service) {
    throw new TypeError(`Expected an RSC publication for ${service}, received ${publication.service}`)
  }
  return publication
}

function requireEntry({ moduleId, entries }: RscManifest, entryId: string) {
  if (!entries.includes(entryId)) throw new TypeError(`Expected an RSC artifact providing ${moduleId}/${entryId}`)
}

export async function loadPublishedRscBuild<T extends { manifest: RscManifest }>(
  file: URL,
  load: (directory: string, options: { signal?: AbortSignal }) => Promise<T>,
  { entryId, ...options }: PublicationOptions & { entryId?: string } = {},
) {
  const { service, directory } = await readRscPublication(file, options)
  const build = await load(fileURLToPath(new URL(directory, file)), { signal: options.signal })
  const { moduleId, buildId } = build.manifest
  if (moduleId !== service || directory !== `${root}${buildId}`) {
    throw new TypeError(`Expected an RSC artifact for ${service}/${directory.slice(root.length)}`)
  }
  if (entryId !== undefined) requireEntry(build.manifest, entryId)
  return build
}

type PublishedEntry = RscRenderer & { target: RscTarget }

async function loadPublishedRenderer(file: URL, { service, signal }: { service: string; signal?: AbortSignal }) {
  const { root, manifest, render } = await loadPublishedRscBuild(
    file,
    async (root, options) => ({ root, ...(await loadRscRenderer(root, options)) }),
    { service, signal },
  )
  const entry = (entryId: string): PublishedEntry => {
    requireEntry(manifest, entryId)
    return { target: { moduleId: service, buildId: manifest.buildId, entryId }, render }
  }
  return { root, manifest, entry }
}

export async function loadPublishedRscProvider<T extends object>(
  file: URL,
  { service, signal }: { service: string; signal?: AbortSignal },
  create: (entry: (entryId: string) => PublishedEntry) => T,
): Promise<T> {
  const { entry, ...artifact } = await loadPublishedRenderer(file, { service, signal })
  signal?.throwIfAborted()
  return provideInternalMethods(create(entry), rscArtifactMethods(artifact))
}

export async function loadPublishedRscEntry(
  file: URL,
  { service, entryId, signal }: { service: string; entryId: string; signal?: AbortSignal },
): Promise<PublishedEntry> {
  const { entry } = await loadPublishedRenderer(file, { service, signal })
  return entry(entryId)
}

async function writeAtomic(file: URL, contents: string) {
  const temporary = new URL(`.rsc-${randomUUID()}.tmp`, file)
  try {
    await writeFile(temporary, contents, { flag: 'wx' })
    await rename(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
}

export function writeRscPublication(file: URL, publication: Publication) {
  return writeAtomic(file, `${JSON.stringify(publicationSchema.parse(publication))}\n`)
}

export async function prepareRscPublicationPack(file: URL, service: string) {
  const { manifest } = await loadPublishedRscBuild(file, openRscArtifact, { service })
  await writeAtomic(new URL(`${root}.npmignore`, file), `/*\n!/${manifest.buildId}/\n`)
}
