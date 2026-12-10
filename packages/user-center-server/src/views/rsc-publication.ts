import { readFile } from 'node:fs/promises'
import { isRscIdentifier } from '@ainess/rsc/manifest'
import { z } from 'zod'
import { userCenter } from '../protocol/namespace.js'

export const publicationFile = new URL('../rsc-publication.json', import.meta.url)

const publicationSchema = z.strictObject({
  service: z.literal(userCenter),
  directory: z.string().refine(path => path.startsWith('rsc/') && isRscIdentifier(path.slice(4))),
})

export async function readPublication(signal?: AbortSignal) {
  return publicationSchema.parse(JSON.parse(await readFile(publicationFile, { encoding: 'utf8', signal })))
}
