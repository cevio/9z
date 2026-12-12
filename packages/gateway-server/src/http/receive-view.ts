import {
  encodeViewRequest,
  openPublicPage,
  pageMethodPrefix,
  publicHOMMethodName,
  scopedPageMethod,
  splitScopedPagePath,
} from '@9z/gateway-shared'
import type { HttpRouteMiddleware } from '@ainess/http'
import { getHttpRequestSignal } from '@ainess/http/request-signal'
import type { Context } from '@deepseek-ai/cordis'
import { pageClient } from '../views/rsc-host.js'
import { copyResponseHeaders } from './headers.js'
import { GatewayHttpError, rpcHttpError } from './http-error.js'
import { checkRequestSize, requestMetadata } from './request-rpc.js'
import { splitServiceRoute } from './target.js'

const flightNavigationType = 'application/vnd.ainess.rsc-navigation.v1'

function trustedLocation(location: string) {
  return location.startsWith('/') && !location.startsWith('//') && !/[\\\s]/u.test(location)
}

export function receiveView(ctx: Context): HttpRouteMiddleware {
  return async (request, next) => {
    const requestTarget = request.originalUrl
    const pathname = requestTarget.split('?', 1)[0]
    if (/^\/[-~](?:\/|$)/u.test(pathname)) return next()

    const signal = getHttpRequestSignal()
    try {
      const route = splitServiceRoute(requestTarget, '/', request.params.namespace)
      if (!route) return next()
      const operation = publicHOMMethodName(route.path, pageMethodPrefix)
      const scope = splitScopedPagePath(route.path)
      if (Buffer.byteLength(pageMethodPrefix + route.path) > 255 || (!operation && !scope)) {
        throw new GatewayHttpError(404, 'No matching service route')
      }
      const payload = encodeViewRequest(requestMetadata(route, request))
      // The catalogue selects the method. Reject here only if neither candidate can carry the payload.
      const candidate =
        operation && (!scope || Buffer.byteLength(operation) <= Buffer.byteLength(scopedPageMethod))
          ? operation
          : scopedPageMethod
      checkRequestSize(candidate, payload, 'View')
      const result = await openPublicPage(ctx.micro, { namespace: route.namespace, path: route.path }, payload, signal)
      if (!('stream' in result)) {
        if (!('location' in result)) {
          request.status = result.status
          return
        }
        if (!trustedLocation(result.location)) {
          request.status = 502
          return
        }
        const headers = copyResponseHeaders({ ...result.headers, location: [result.location] })
        for (const [name, values] of Object.entries(headers)) request.set(name, values)
        request.status = result.status
        return
      }

      const provider = result.providers?.at(-1) ?? route.namespace
      const supported = await ctx.gatewayView.supports(result.target, provider, signal).catch(async error => {
        await result.stream.close().catch(() => {})
        throw error
      })
      if (!supported) {
        await result.stream.close()
        request.status = 502
        return
      }
      const layout = result.status === 200 ? ctx.gatewayView.viewMounts.get(route.namespace)?.layout : undefined
      if (result.status >= 400) {
        request.status = result.status
        request.vary('Accept')
        if (request.accepts('html', flightNavigationType) !== 'html') {
          await result.stream.close()
          return
        }
      }
      await ctx.gatewayView.renderStream(request, result, {
        ...pageClient,
        path: pathname,
        ...(layout?.directPaths.includes(route.path) && {
          clientEntry: layout.clientEntry,
          layout: layout.render,
        }),
      })
    } catch (error) {
      if (signal?.aborted) return
      const failure = rpcHttpError(error)
      if (!failure) throw error
      request.status = failure.status
    }
  }
}
