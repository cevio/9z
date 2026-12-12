import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { namespaceSchema } from '@9z/gateway-shared/protocol'
import type { RscRenderRequest } from '@ainess/rsc'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { isRscIdentifier } from '@ainess/rsc/manifest'
import { loadRscRenderer } from '@ainess/rsc/modules'
import { z } from 'zod'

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

/** Resolves a build with already validated Ainess identifiers under the configured artifact directory. */
export function rscBuildDirectory(
  artifactDirectory: string,
  { moduleId, buildId }: { moduleId: string; buildId: string },
) {
  return join(artifactDirectory, moduleId, buildId)
}

export async function readRscPublication(
  file: URL | string,
  { service, signal }: { service?: string; signal?: AbortSignal } = {},
): Promise<Publication> {
  const publication = publicationSchema.parse(JSON.parse(await readFile(file, { encoding: 'utf8', signal })))
  if (service !== undefined && service !== publication.service) {
    throw new TypeError(`Expected an RSC publication for ${service}, received ${publication.service}`)
  }
  return publication
}

export async function loadPublishedRscEntry(
  file: URL,
  { service, entryId, signal }: { service: string; entryId: string; signal?: AbortSignal },
) {
  const { directory } = await readRscPublication(file, { service, signal })
  const renderer = await loadRscRenderer(fileURLToPath(new URL(directory, file)), { signal })
  const { moduleId, buildId, entries } = renderer.manifest
  if (moduleId !== service || !entries.includes(entryId)) {
    throw new TypeError(`Expected an RSC artifact providing ${service}/${entryId}`)
  }
  return {
    target: { moduleId, buildId, entryId },
    render: (request: RscRenderRequest) => renderer.render(request),
  }
}

async function writeAtomic(file: URL, contents: string) {
  const temporary = new URL(`.rsc-${randomUUID()}.tmp`, file)
  try {
    await writeFile(temporary, contents, { flag: 'wx' })
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
}

export function writeRscPublication(file: URL, publication: Publication) {
  return writeAtomic(file, `${JSON.stringify(publicationSchema.parse(publication))}\n`)
}

export async function prepareRscPublicationPack(file: URL, service: string) {
  const { directory } = await readRscPublication(file, { service })
  await openRscArtifact(fileURLToPath(new URL(directory, file)))
  await writeAtomic(new URL(`${root}.npmignore`, file), `/*\n!/${directory.slice(root.length)}/\n`)
}
