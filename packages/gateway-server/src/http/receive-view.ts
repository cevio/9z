import { decodeViewResolution, encodeViewRequest } from '@9z/gateway-shared'
import type { HttpRouteMiddleware } from '@ainess/http'
import { getHttpRequestSignal } from '@ainess/http/request-signal'
import type { Context } from '@deepseek-ai/cordis'
import { pageClient, toRenderSlot } from '../views/rsc-host.js'
import { copyResponseHeaders } from './headers.js'
import { rpcHttpError } from './http-error.js'
import { checkRequestSize, requestMetadata, resolvePublicRpc } from './request-rpc.js'
import { type alternateViewPrefix, serviceRouteMethod, splitServiceRoute } from './target.js'

function trustedLocation(location: string) {
  return location.startsWith('/') && !location.startsWith('//') && !/[\\\s]/u.test(location)
}

export function receiveView(ctx: Context, prefix: '/' | typeof alternateViewPrefix): HttpRouteMiddleware {
  return async (request, next) => {
    const requestTarget = request.originalUrl
    const pathname = requestTarget.split('?', 1)[0]
    if (prefix === '/' && /^\/(?:-|~)(?:\/|$)/u.test(pathname)) return next()

    const signal = getHttpRequestSignal()
    try {
      const route = splitServiceRoute(requestTarget, prefix, request.params.namespace)
      if (!route) return next()
      const operation = serviceRouteMethod(route.path)
      const payload = encodeViewRequest(requestMetadata(route, request))
      checkRequestSize(operation, payload, 'View')
      const forward = await resolvePublicRpc(ctx.micro, { namespace: route.namespace, operation }, signal)
      const result = await forward(payload, decodeViewResolution)
      if (result.status === 400 || result.status === 404) {
        request.status = result.status
        return
      }
      if (result.status !== 200) {
        if (!trustedLocation(result.location)) {
          request.status = 502
          return
        }
        const headers = copyResponseHeaders({ ...result.headers, location: [result.location] })
        for (const [name, values] of Object.entries(headers)) request.set(name, values)
        request.status = result.status
        return
      }

      if (!result.slots.every(({ target }) => ctx.gatewayView.supports(target, route.namespace))) {
        request.status = 502
        return
      }
      const layout = ctx.gatewayView.viewMounts.get(route.namespace)?.layout
      await ctx.gatewayView.renderPage(
        request,
        { title: result.title, slots: result.slots.map(toRenderSlot) },
        {
          ...pageClient,
          path: pathname,
          ...(layout?.directPaths.includes(route.path) && {
            clientEntry: layout.clientEntry,
            layout: layout.render,
          }),
        },
      )
    } catch (error) {
      if (signal?.aborted) return
      const failure = rpcHttpError(error)
      if (!failure) throw error
      request.status = failure.status
    }
  }
}
