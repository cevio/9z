import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import { type RpcMethod, RpcError, RpcMode, rpcPayloadLimit } from '@ainess/rpc'
import type { VerifiedRscArtifact } from '@ainess/rsc/artifact'
import { isRscIdentifier, type RscManifest } from '@ainess/rsc/manifest'
import { z } from 'zod'

export const describeMethod = 'rsc.artifact.describe'
export const pullMethod = 'rsc.artifact.pull'
const identifier = z.string().refine(isRscIdentifier)
export const buildIdentity = z.strictObject({ moduleId: identifier, buildId: identifier })
export type BuildIdentity = z.infer<typeof buildIdentity>
export const description = buildIdentity.extend({
  version: z.literal(1),
  manifestSize: z.int().positive(),
  size: z.int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
})
export type ArtifactDescription = z.infer<typeof description>

export function describeManifest(manifest: RscManifest) {
  const bytes = Buffer.from(JSON.stringify(manifest))
  const meta: ArtifactDescription = {
    version: 1,
    moduleId: manifest.moduleId,
    buildId: manifest.buildId,
    manifestSize: bytes.length,
    size: manifest.files.reduce((total, file) => total + file.size, 0),
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
  return { meta, bytes }
}

function readTarget(data: Uint8Array) {
  try {
    return buildIdentity.parse(JSON.parse(Buffer.from(data).toString()))
  } catch (cause) {
    throw new RpcError('INVALID_ARGUMENT', 'Expected an RSC moduleId and buildId', { cause })
  }
}

/** Each RPC frame belongs to one file. The canonical manifest precedes its files in declaration order. */
export function rscArtifactMethods({ root, manifest }: VerifiedRscArtifact) {
  const { bytes, meta } = describeManifest(manifest)
  const metadata = Buffer.from(JSON.stringify(meta))
  return [
    {
      name: describeMethod,
      mode: RpcMode.Unary,
      handle({ data }) {
        if (data.length) throw new RpcError('INVALID_ARGUMENT', 'RSC describe takes no input')
        return metadata
      },
    },
    {
      name: pullMethod,
      mode: RpcMode.ServerStream,
      async *handle({ data, signal }): AsyncGenerator<Uint8Array> {
        const target = readTarget(data)
        if (target.moduleId !== manifest.moduleId || target.buildId !== manifest.buildId) {
          throw new RpcError('NOT_FOUND', 'Unknown RSC build')
        }
        const limit = rpcPayloadLimit()
        for (let offset = 0; offset < bytes.length; offset += limit) {
          signal.throwIfAborted()
          yield bytes.subarray(offset, offset + limit)
        }
        for (const file of manifest.files) {
          signal.throwIfAborted()
          yield* createReadStream(join(root, file.path), { signal, highWaterMark: limit })
        }
      },
    },
  ] as const satisfies readonly RpcMethod[]
}
