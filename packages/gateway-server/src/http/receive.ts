import { randomUUID } from 'node:crypto'
import type { HttpRouteMiddleware } from '@ainess/http'
import { getHttpRequestSignal } from '@ainess/http/request-signal'
import { RpcError, rpcPayloadLimit } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { encodeHomRequest, type HomRequest } from '@9z/gateway-shared'
import type {} from '../models/gateway-ingress.model.js'
import { parseJsonBody, requestMediaType } from './body.js'
import { copyRequestHeaders, copyResponseHeaders } from './headers.js'
import { GatewayHttpError } from './http-error.js'
import type {} from './ingress.js'
import { type apiPrefix, ingressPrefix, serviceRouteMethod, splitServiceRoute, uploadPrefix } from './target.js'

function encodeRequest(operation: string, request: HomRequest): ReturnType<typeof encodeHomRequest> {
  let payload: ReturnType<typeof encodeHomRequest>
  try {
    payload = encodeHomRequest(request)
  } catch (error) {
    throw new GatewayHttpError(400, 'Invalid HOM request', { cause: error })
  }
  if (payload.byteLength > rpcPayloadLimit(operation)) throw new GatewayHttpError(413, 'HOM payload is too large')
  return payload
}

function classifyError(error: unknown): GatewayHttpError | undefined {
  if (error instanceof GatewayHttpError) return error
  if (!(error instanceof RpcError)) return
  if (error.code === 'NOT_FOUND') return new GatewayHttpError(404, 'No matching service route')
  if (error.code === 'UNAVAILABLE') return new GatewayHttpError(503, 'Target service is unavailable')
  if (error.code === 'DEADLINE_EXCEEDED') return new GatewayHttpError(504, 'Target service deadline exceeded')
  return new GatewayHttpError(502, 'Target service response failed')
}

export function receiveMicroRequest(
  ctx: Context,
  prefix: typeof ingressPrefix | typeof apiPrefix | typeof uploadPrefix,
): HttpRouteMiddleware {
  return async (http, next) => {
    const requestTarget = http.originalUrl
    // The native loader matches URL equivalents; only the literal Gateway prefixes enter HOM.
    if (!requestTarget.startsWith(prefix)) return next()
    if (prefix === ingressPrefix && /^\/-\/(?:api|upload|rsc)(?:\/|\?|$)/u.test(requestTarget)) return next()

    const requestId = randomUUID()
    const signal = getHttpRequestSignal()
    let discard: (() => Promise<void>) | undefined
    http.set('x-request-id', requestId)
    try {
      const route = splitServiceRoute(requestTarget, prefix, http.params.namespace)
      if (!route) return next()
      const operation = serviceRouteMethod(route.path)
      const metadata = {
        ...route,
        requestTarget,
        requestId,
        method: http.method,
        headers: copyRequestHeaders(http.req.rawHeaders),
      }
      let data: HomRequest
      const mediaType = requestMediaType(http.req.headers['content-type'])
      if (prefix === uploadPrefix || (prefix === ingressPrefix && mediaType === 'multipart/form-data')) {
        const upload = await ctx.gatewayIngress.stage(http.req, signal)
        discard = upload.discard
        data = { ...metadata, upload: upload.content }
      } else {
        const body = await parseJsonBody(http.req, ctx.gatewayIngress.maxJsonBytes, signal)
        data = body === undefined ? metadata : { ...metadata, body }
      }
      const payload = encodeRequest(operation, data)
      signal?.throwIfAborted()
      // Once forwarded, the receiver can still be reading when the HTTP caller cancels.
      discard = undefined
      const response = await ctx.models.gatewayIngress.forward(
        { namespace: route.namespace, operation, payload },
        {
          caller: null,
          signal,
        },
      )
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
      const failure = classifyError(error)
      if (!failure) throw error
      if (!http.req.complete) http.set('connection', 'close')
      http.status = failure.status
      http.body = { error: failure.message, requestId }
    } finally {
      await discard?.().catch(error => ctx.logger.error(error))
    }
  }
}
