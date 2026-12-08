import { readFile } from 'node:fs/promises'
import { adminNavigationService } from '@9z/admin-shared'
import { isRscIdentifier } from '@ainess/rsc/manifest'
import { z } from 'zod'

export const rscPublicationFile = new URL('../rsc-publication.json', import.meta.url)

const publicationSchema = z.strictObject({
  service: z.literal(adminNavigationService),
  directory: z
    .string()
    .refine(
      path => path.startsWith('rsc/') && isRscIdentifier(path.slice('rsc/'.length)),
      'Expected a published RSC build directory',
    ),
})

export async function readRscPublication(signal?: AbortSignal) {
  return publicationSchema.parse(JSON.parse(await readFile(rscPublicationFile, { encoding: 'utf8', signal })))
}
