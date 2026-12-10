import { randomUUID } from 'node:crypto'
import { findPublicHOMRpc, type ViewRequestInput } from '@9z/gateway-shared'
import type { HttpRouteMiddleware } from '@ainess/http'
import type { MicroClient } from '@ainess/micro'
import { RpcError, rpcPayloadLimit } from '@ainess/rpc'
import { copyRequestHeaders } from './headers.js'
import { GatewayHttpError } from './http-error.js'

export function requestMetadata(
  route: Pick<ViewRequestInput, 'namespace' | 'path' | 'rawQuery'>,
  request: Parameters<HttpRouteMiddleware>[0],
  requestId: string = randomUUID(),
): ViewRequestInput {
  return {
    ...route,
    requestTarget: request.originalUrl,
    requestId,
    method: request.method,
    headers: copyRequestHeaders(request.req.rawHeaders),
  }
}

export function checkRequestSize(operation: string, payload: Uint8Array, protocol: 'View' | 'HOM') {
  if (payload.byteLength > rpcPayloadLimit(operation))
    throw new GatewayHttpError(413, `${protocol} payload is too large`)
}

export async function resolvePublicRpc(
  micro: Pick<MicroClient, 'request'>,
  { namespace, operation }: { namespace: string; operation: string },
  signal?: AbortSignal,
) {
  const invoke = await findPublicHOMRpc(micro, { namespace, operation }, { signal })
  if (!invoke) throw new RpcError('NOT_FOUND', 'No matching service route')
  return invoke
}
