import { rpcPayloadLimit } from '@ainess/rpc'
import { decodeJson, encodeJson, rpcFrames } from '@9z/gateway-shared/protocol'
import type { MicroClient } from '@ainess/micro'
import { z } from 'zod'

import { scopeId } from '@9z/user-center-shared/scopes'
import { accessIdentity } from '@9z/auth-center-shared/access'
export const descriptor = z.strictObject({
  kind: z.enum(['tool', 'prompt', 'resource']),
  name: z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/),
  description: z.string().min(1),
  scope: scopeId,
  uri: z.url().optional(),
  inputSchema: z.record(z.string(), z.json()),
})
export type Descriptor = z.infer<typeof descriptor>
export const invocation = z.strictObject({
  kind: descriptor.shape.kind,
  name: descriptor.shape.name,
  uri: descriptor.shape.uri,
  input: z.record(z.string(), z.unknown()),
  caller: accessIdentity,
})
export const providerRequest = z.union([z.strictObject({ caller: accessIdentity }), invocation])
export const providerMethod = 'mcp.provider'
export const oauthMethod = 'mcp.oauth'
export const oauthRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('register'), params: z.record(z.string(), z.json()) }),
  z.strictObject({ action: z.literal('authorize'), params: z.record(z.string(), z.string()) }),
  z.strictObject({
    action: z.literal('decide'),
    params: z.record(z.string(), z.string()),
    selected: z.array(z.string()),
    cookie: z.string(),
  }),
  z.strictObject({ action: z.enum(['token', 'revoke']), params: z.record(z.string(), z.string()) }),
])
export type OAuthRequest = z.infer<typeof oauthRequest>
export const oauthResponse = z.strictObject({
  status: z.int(),
  location: z.string().optional(),
  cookie: z.string().optional(),
  body: z.record(z.string(), z.json()).optional(),
})
export type OAuthResponse = z.infer<typeof oauthResponse>
export type Client = Pick<MicroClient, 'request'>
export type Authorize = (input: OAuthRequest, signal?: AbortSignal) => Promise<OAuthResponse>
export function oauthClient(micro: Client, service: string): Authorize {
  return async (input, signal) =>
    oauthResponse.parse(decodeJson(await micro.request(service, oauthMethod, encodeJson(input), { signal })))
}
const frameSize = rpcPayloadLimit()
export function chunks(value: unknown, signal: AbortSignal) {
  return rpcFrames(encodeJson(value), frameSize, signal)
}
export async function receive(input: AsyncIterable<Uint8Array>) {
  const result = []
  for await (const frame of input) result.push(frame)
  return decodeJson(Buffer.concat(result))
}
export type ProviderClient = Pick<MicroClient, 'stream'>
export function callProvider(
  micro: ProviderClient,
  service: string,
  command: z.infer<typeof providerRequest>,
  signal: AbortSignal,
) {
  return receive(micro.stream(service, providerMethod, undefined, { signal, input: abort => chunks(command, abort) }))
}
