import { randomUUID } from 'node:crypto'
import type { HttpRouteMiddleware } from '@ainess/http'
import { getHttpRequestSignal } from '@ainess/http/request-signal'
import type { Context } from '@deepseek-ai/cordis'
import { decodeHomResponse, encodeHomRequest, type HomRequestInput } from '@9z/gateway-shared'
import { parseJsonBody, requestMediaType } from './body.js'
import { copyResponseHeaders } from './headers.js'
import { GatewayHttpError, rpcHttpError } from './http-error.js'
import type {} from './ingress.js'
import { checkRequestSize, requestMetadata, resolvePublicRpc } from './request-rpc.js'
import { ingressPrefix, serviceRouteMethod, splitServiceRoute } from './target.js'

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
    if (!requestTarget.startsWith(ingressPrefix)) return next()
    if (/^\/-\/rsc(?:\/|\?|$)/u.test(requestTarget)) return next()

    const requestId = randomUUID()
    const signal = getHttpRequestSignal()
    let discard: (() => Promise<void>) | undefined
    http.set('x-request-id', requestId)
    try {
      const route = splitServiceRoute(requestTarget, ingressPrefix, http.params.namespace)
      if (!route) return next()
      const operation = serviceRouteMethod(route.path)
      const forward = await resolvePublicRpc(ctx.micro, { namespace: route.namespace, operation }, signal)
      const metadata = requestMetadata(route, http, requestId)
      let data: HomRequestInput
      const mediaType = requestMediaType(http.req.headers['content-type'])
      if (mediaType === 'multipart/form-data') {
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
      const response = await forward(payload, decodeHomResponse)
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
      await discard?.().catch(error => ctx.logger.error(error))
    }
  }
}
