import type { IncomingMessage } from 'node:http'
import { decodeJson, type JsonValue } from '@9z/gateway-shared'
import { GatewayHttpError } from './http-error.js'

export function checkContentLength(request: IncomingMessage, limit: number): void {
  if (Number(request.headers['content-length']) > limit) {
    throw new GatewayHttpError(413, 'Request body is too large')
  }
}

export function requireIdentityEncoding(request: IncomingMessage): void {
  const encoding = request.headers['content-encoding']
  if (encoding && encoding.trim().toLowerCase() !== 'identity') {
    throw new GatewayHttpError(415, 'Unsupported content encoding')
  }
}

export async function readJsonBytes(request: IncomingMessage, mediaType: string, limit: number, signal?: AbortSignal) {
  checkContentLength(request, limit)
  const chunks: Buffer[] = []
  let length = 0
  // Releasing this iterator on a rejection leaves the HTTP socket available for a 4xx response.
  for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    signal?.throwIfAborted()
    if (length === 0) {
      if (mediaType !== 'application/json' && !(mediaType.startsWith('application/') && mediaType.endsWith('+json'))) {
        throw new GatewayHttpError(415, 'Expected an application/json request')
      }
      requireIdentityEncoding(request)
    }
    length += chunk.length
    if (length > limit) throw new GatewayHttpError(413, 'JSON request body is too large')
    chunks.push(chunk)
  }

  return Buffer.concat(chunks, length)
}
export async function parseJsonBody(
  request: IncomingMessage,
  mediaType: string,
  limit: number,
  signal?: AbortSignal,
): Promise<JsonValue | undefined> {
  const bytes = await readJsonBytes(request, mediaType, limit, signal)
  if (!bytes.length) return
  try {
    return decodeJson(bytes) as JsonValue
  } catch (error) {
    throw new GatewayHttpError(400, 'Invalid JSON request body', { cause: error })
  }
}
