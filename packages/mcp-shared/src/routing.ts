import { createHash } from 'node:crypto'
import { decodeJson, encodeJson, readRpcReplicas } from '@9z/gateway-shared'
import type { RpcAddress } from '@ainess/rpc'
import { waitForSignal } from '@ainess/runtime/abort'
import { descriptor, type Descriptor } from './protocol.js'

const routeReply = descriptor.pick({ name: true, scope: true })
export const routeMethod = 'mcp.route'
type Discovery = { list(query: { service: string }): Promise<readonly RpcAddress[]> }
export type ResolveMcpRoute = ReturnType<typeof resolveMcpRoute>

export function routeKey(kind: Descriptor['kind'], id: string) {
  return `mcp:${kind}:${createHash('sha256').update(id).digest('base64url')}`
}

export function resolveMcpRoute(discovery: Discovery) {
  return async (kind: Descriptor['kind'], id: string, signal: AbortSignal) => {
    signal.throwIfAborted()
    const key = routeKey(kind, id)
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(3000)])
    const addresses = await waitForSignal(discovery.list({ service: key }), deadline)
    if (!addresses.length) return null
    const query = encodeJson(key)
    const routes = await readRpcReplicas(addresses, deadline, async (peer, signal) =>
      routeReply.parse(decodeJson(await peer.request(routeMethod, query, { signal }))),
    )
    const [first] = routes
    if (routes.some(({ name, scope }) => name !== first.name || scope !== first.scope))
      throw new Error('Conflicting MCP routes')
    return first
  }
}
