import type { MicroClient } from '@ainess/micro'
import { RpcError } from '@ainess/rpc'
import { z } from 'zod'
import { authCenter } from './authorization-scene.js'

export const accessIdentity = z.strictObject({
  userId: z.uuid(),
  clientId: z.string(),
  resource: z.url(),
  grantId: z.string(),
  authTime: z.int().positive(),
  scopes: z.array(z.string()),
})
export type AccessIdentity = z.infer<typeof accessIdentity>

export const accessMethod = 'authorization.access'
export const accessRequest = z
  .strictObject({
    token: z.string().min(1),
    resource: z.url().optional(),
    // null authenticates the session without resolving any permission directory.
    scope: z.string().min(1).nullable().optional(),
  })
  .refine(({ resource, scope }) => !!resource || !!scope)
export type AccessRequest = z.infer<typeof accessRequest>
export type VerifyAccess = (request: AccessRequest, signal: AbortSignal) => Promise<AccessIdentity | null>

export function bearerToken(values?: readonly string[]) {
  if (values === undefined) return undefined
  return values.length === 1 ? (/^Bearer +([a-z0-9._~-]+)$/i.exec(values[0])?.[1] ?? null) : null
}

type Client = Pick<MicroClient, 'request'>
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const result = accessIdentity.nullable()
export function accessVerifier(client: Client): VerifyAccess {
  return async (input, signal) => {
    const data = encoder.encode(JSON.stringify(input))
    const reply = await client.request(authCenter, accessMethod, data, { signal })
    try {
      return result.parse(JSON.parse(decoder.decode(reply)))
    } catch (cause) {
      throw new RpcError('INTERNAL', 'Invalid access response', { cause })
    }
  }
}
export async function delegatedIdentity(client: Client, values: readonly string[], scope: string, signal: AbortSignal) {
  const token = bearerToken(values)
  return token ? accessVerifier(client)({ token, scope }, signal) : null
}
