import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { namespaceSchema } from '@9z/gateway-shared'
import { isRscIdentifier } from '@ainess/rsc/manifest'
import { z } from 'zod'

export const rscMountsFile = new URL('../rsc-mounts.json', import.meta.url)
export const homePublicationFile = new URL('../home-publication.json', import.meta.url)
export const homeEntryId = 'home'

export const rscMountSchema = z.strictObject({
  service: namespaceSchema,
  directory: z.string().refine(directory => {
    const [root, ...segments] = directory.split('/')
    return root === 'rsc' && segments.length === 2 && segments.every(isRscIdentifier)
  }, 'Expected a mounted directory rsc/<moduleId>/<buildId>'),
})

const rscMountsSchema = z.array(rscMountSchema)

export async function readRscMounts() {
  const mounts = rscMountsSchema.parse(JSON.parse(await readFile(rscMountsFile, 'utf8')))
  const base = dirname(fileURLToPath(rscMountsFile))
  return mounts.map(({ service, directory }) => ({ service, directory: resolve(base, directory) }))
}
