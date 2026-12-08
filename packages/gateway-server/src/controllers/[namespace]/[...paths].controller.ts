import { randomUUID } from 'node:crypto'
import { encodeViewRequest, viewResolveMethod } from '@9z/gateway-shared'
import type { HttpControllerModule } from '@ainess/http/controllers'
import { getHttpRequestSignal } from '@ainess/http/request-signal'
import { RpcError, rpcPayloadLimit } from '@ainess/rpc'
import { copyRequestHeaders, copyResponseHeaders } from '../../http/headers.js'
import { GatewayHttpError } from '../../http/http-error.js'
import { splitServiceRoute } from '../../http/target.js'
import { controlLayout } from '../../views/layout.js'
import type {} from '../../models/view.model.js'
import { pageClient, toRenderSlot } from '../../views/rsc-host.js'

const payloadLimit = rpcPayloadLimit(viewResolveMethod)

function trustedLocation(location: string) {
  return location.startsWith('/') && !location.startsWith('//') && !/[\\\s]/u.test(location)
}

const view: HttpControllerModule = ctx => ({
  method: 'GET',
  middlewares: [
    async request => {
      const requestTarget = request.originalUrl
      const pathname = requestTarget.split('?', 1)[0]
      if (pathname === '/-' || pathname.startsWith('/-/')) return

      const signal = getHttpRequestSignal()
      try {
        const route = splitServiceRoute(requestTarget, '/', request.params.namespace)
        if (!route) return
        const payload = encodeViewRequest({
          ...route,
          requestTarget,
          method: request.method,
          requestId: randomUUID(),
          headers: copyRequestHeaders(request.req.rawHeaders),
        })
        if (payload.byteLength > payloadLimit) {
          request.status = 413
          return
        }
        const result = await ctx.models.publicView.resolve(
          { namespace: route.namespace, payload },
          { caller: null, signal },
        )
        if (result.status === 404) {
          request.status = 404
          return
        }
        if (result.status !== 200) {
          if (!trustedLocation(result.location)) {
            request.status = 502
            return
          }
          const { location } = copyResponseHeaders({ location: [result.location] })
          request.set('Location', location)
          request.status = result.status
          return
        }

        const delegated = route.namespace === 'control'
        if (
          !result.slots.every(
            ({ target, service = route.namespace }) =>
              (service === route.namespace || delegated) && ctx.gatewayView.supports(target, service),
          )
        ) {
          request.status = 502
          return
        }
        const useControlLayout = delegated && result.layout === 'control'
        await ctx.gatewayView.renderPage(
          request,
          { title: result.title, slots: result.slots.map(toRenderSlot) },
          {
            ...pageClient,
            path: pathname,
            ...(useControlLayout && { clientEntry: `${pageClient.clientEntry}?layout=control`, layout: controlLayout }),
          },
        )
      } catch (error) {
        if (signal?.aborted) return
        if (error instanceof GatewayHttpError) {
          request.status = error.status
          return
        }
        if (error instanceof RpcError) {
          switch (error.code) {
            case 'NOT_FOUND':
              request.status = 404
              break
            case 'DEADLINE_EXCEEDED':
              request.status = 504
              break
            case 'UNAVAILABLE':
              request.status = 503
              break
            default:
              request.status = 502
          }
          return
        }
        throw error
      }
    },
  ],
})

export default view
