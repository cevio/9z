import { type RpcAddress, type RpcCall, type RpcMethod, type RpcStreamingCall, RpcError, RpcPeer } from '@ainess/rpc'
import {
  decodeGatewayRequest,
  decodeJson,
  gatewayRequestSchema,
  type GatewayRequest,
  type HomRequest,
  type ViewRequest,
} from './protocol.js'

export async function readRpcReplicas<T>(
  addresses: readonly RpcAddress[],
  deadline: AbortSignal,
  read: (peer: RpcPeer, signal: AbortSignal) => Promise<T>,
) {
  const stop = new AbortController()
  const signal = AbortSignal.any([deadline, stop.signal])
  try {
    return await Promise.all(
      addresses.map(async address => {
        const peer = await RpcPeer.connect(address, { signal })
        try {
          return await read(peer, signal)
        } finally {
          await peer.close()
        }
      }),
    )
  } finally {
    stop.abort()
  }
}

export function decodeGatewayCall(call: RpcCall, kind: 'hom'): HomRequest
export function decodeGatewayCall(call: RpcCall, kind: 'view'): ViewRequest
export function decodeGatewayCall(call: RpcCall, kind: GatewayRequest['kind']) {
  call.signal.throwIfAborted()
  let data: GatewayRequest
  try {
    data = decodeGatewayRequest(call.data)
  } catch (cause) {
    throw new RpcError('INVALID_ARGUMENT', 'Invalid Gateway request', { cause })
  }
  if (data.kind !== kind) throw new RpcError('NOT_FOUND', 'Unsupported Gateway request kind')
  return data
}

function isGatewayRequest(data: Uint8Array) {
  if (!data.byteLength) return false
  try {
    const input = decodeJson(data)
    if (!input || typeof input !== 'object' || !('kind' in input)) return false
    return gatewayRequestSchema.safeParse(input).success
  } catch {
    // Internal RPC owns payloads that the Gateway codec cannot decode or validate.
    return false
  }
}

export function guardInternal<T extends RpcMethod>(method: T): T {
  return {
    ...method,
    handle(call: RpcStreamingCall) {
      if (isGatewayRequest(call.data)) throw new RpcError('NOT_FOUND', 'RPC method is internal')
      return method.handle(call)
    },
  }
}
