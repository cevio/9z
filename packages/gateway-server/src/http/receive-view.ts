import { encodeViewRequest, openPublicPage, pageMethodPrefix } from '@9z/gateway-shared'
import type { HttpRouteMiddleware } from '@ainess/http'
import { getHttpRequestSignal } from '@ainess/http/request-signal'
import type { Context } from '@deepseek-ai/cordis'
import { pageClient } from '../views/rsc-host.js'
import { copyResponseHeaders } from './headers.js'
import { rpcHttpError } from './http-error.js'
import { checkRequestSize, requestMetadata } from './request-rpc.js'
import { serviceRouteMethod, splitServiceRoute } from './target.js'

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
      const operation = serviceRouteMethod(route.path, pageMethodPrefix)
      const payload = encodeViewRequest(requestMetadata(route, request))
      checkRequestSize(operation, payload, 'View')
      const result = await openPublicPage(ctx.micro, { namespace: route.namespace, operation }, payload, signal)
      if (result.status !== 200) {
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

      if (!ctx.gatewayView.supports(result.target, route.namespace)) {
        await result.stream.close()
        request.status = 502
        return
      }
      const layout = ctx.gatewayView.viewMounts.get(route.namespace)?.layout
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
