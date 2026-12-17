import { Readable } from 'node:stream'
import { rpcPayloadLimit } from '@ainess/rpc'
import { randomUUID } from 'node:crypto'
import type { HttpRouteMiddleware } from '@ainess/http'
import { getHttpRequestSignal } from '@ainess/http/request-signal'
import type { Context } from '@deepseek-ai/cordis'
import {
  rpcFrames,
  decodeHomResponse,
  encodeHomRequest,
  findPublicHOMRpc,
  type HomRequestInput,
  publicHOMMethodName,
} from '@9z/gateway-shared'
import { gatewayIngressPrefix } from '@9z/gateway-shared/paths'
import { parseJsonBody, readJsonBytes } from './body.js'
import { ambiguousAuthorization, copyResponseHeaders } from './headers.js'
import { GatewayHttpError, rpcHttpError } from './http-error.js'
import type {} from './ingress.js'
import { checkRequestSize, requestMetadata } from './request-rpc.js'
import { splitServiceRoute } from './target.js'

function encodeRequest(operation: string, request: HomRequestInput): ReturnType<typeof encodeHomRequest> {
  let payload: ReturnType<typeof encodeHomRequest>
  try {
    payload = encodeHomRequest(request)
  } catch (error) {
    throw new GatewayHttpError(400, 'Invalid HOM request', { cause: error })
  }
  checkRequestSize(operation, payload, 'HOM')
  return payload
}

export function receiveMicroRequest(ctx: Context): HttpRouteMiddleware {
  return async (http, next) => {
    const requestTarget = http.originalUrl
    // The native loader matches URL equivalents; HOM only accepts the literal prefix.
    if (!requestTarget.startsWith(gatewayIngressPrefix)) return next()
    if (/^\/-\/rsc(?:\/|\?|$)/u.test(requestTarget)) return next()

    const requestId = randomUUID()
    const signal = getHttpRequestSignal()
    let upload: Awaited<ReturnType<typeof ctx.gatewayIngress.stage>> | undefined
    http.set('x-request-id', requestId)
    try {
      const route = splitServiceRoute(requestTarget.slice(gatewayIngressPrefix.length), http.params.namespace)
      const operation = publicHOMMethodName(route.path)
      if (!operation) throw new GatewayHttpError(404, 'No matching service route')
      const forward = await findPublicHOMRpc(ctx.micro, { namespace: route.namespace, operation }, { signal })
      if (!forward) throw new GatewayHttpError(404, 'No matching service route')
      if (ambiguousAuthorization(http.req.headersDistinct))
        throw new GatewayHttpError(400, 'Ambiguous Authorization header')
      const metadata = requestMetadata(route, http, requestId)
      let data: HomRequestInput
      const contentType = http.req.headers['content-type'] ?? ''
      const mediaType = contentType.split(';', 1)[0].trim().toLowerCase()
      let json: Uint8Array | undefined
      if (forward.maxJsonBytes) {
        if (mediaType !== 'application/json') throw new GatewayHttpError(415, 'Expected application/json')
        json = await readJsonBytes(http.req, mediaType, forward.maxJsonBytes, signal)
        data = metadata
      } else if (mediaType === 'multipart/form-data') {
        upload = await ctx.gatewayIngress.stage(http.req, contentType, signal)
        data = { ...metadata, upload: upload.content }
      } else {
        data = { ...metadata, body: await parseJsonBody(http.req, mediaType, ctx.gatewayIngress.maxJsonBytes, signal) }
      }
      const payload = encodeRequest(forward.operation, data)
      signal?.throwIfAborted()
      if (upload?.input && !forward.acceptsUpload) throw new GatewayHttpError(400, 'Target does not accept files')
      const download = await forward.download?.(payload)
      if (download?.metadata) {
        const { type, filename, length, fallback } = download.metadata
        const name = encodeURIComponent(filename).replace(/['()*]/gu, c => `%${c.charCodeAt(0).toString(16)}`)
        const stream = 'streamed' in download.metadata ? download.metadata : undefined
        if (http.method === 'HEAD') {
          await download.frames.return?.()
          http.body = null
        } else http.body = Readable.from(download.frames, { objectMode: false })
        http.status = download.metadata.status
        if (stream) {
          http.set('x-content-type-options', 'nosniff')
          if (stream.etag) http.set('etag', stream.etag)
          if (stream.acceptRanges || stream.range) http.set('accept-ranges', 'bytes')
          if (stream.range) {
            const { start, total } = stream.range
            http.set('content-range', `bytes ${start}-${start + length - 1}/${total}`)
          }
        }
        http.set('content-type', type)
        http.set(
          'content-disposition',
          `${stream?.inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${name}`,
        )
        http.set('cache-control', 'private, no-store')
        http.set('content-length', String(length))
        return
      }
      const bytes = json
      const response =
        download?.error ??
        (await forward(
          payload,
          decodeHomResponse,
          bytes ? abort => rpcFrames(bytes, rpcPayloadLimit(), abort) : upload?.input,
        ))
      signal?.throwIfAborted()
      const hasJsonBody = response.body !== undefined
      const headers = copyResponseHeaders(response.headers, hasJsonBody)
      if (hasJsonBody) {
        http.type = 'application/json'
        http.body = JSON.stringify(response.body)
      } else {
        http.body = null
      }
      http.status = response.status
      for (const [key, values] of Object.entries(headers)) http.set(key, values)
      http.set('x-request-id', requestId)
    } catch (error) {
      signal?.throwIfAborted()
      const failure = rpcHttpError(error)
      if (!failure) throw error
      if (!http.req.complete) http.set('connection', 'close')
      http.status = failure.status
      http.body = { error: failure.message, requestId }
    } finally {
      await upload?.discard?.().catch(error => ctx.logger.error(error))
    }
  }
}
