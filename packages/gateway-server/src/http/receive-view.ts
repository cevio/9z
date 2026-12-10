import { randomUUID } from 'node:crypto'
import { adminNavigationService, listAdminNavigation } from '@9z/admin-shared'
import { encodeViewRequest, namespaceSchema, type ViewRequest, type ViewResolution } from '@9z/gateway-shared'
import type { HttpRouteMiddleware } from '@ainess/http'
import { getHttpRequestSignal } from '@ainess/http/request-signal'
import { RpcError, rpcPayloadLimit } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '../models/view.model.js'
import { controlLayout } from '../views/layout.js'
import { pageClient, toRenderSlot } from '../views/rsc-host.js'
import { copyRequestHeaders, copyResponseHeaders } from './headers.js'
import { GatewayHttpError } from './http-error.js'
import { type alternateViewPrefix, serviceRouteMethod, splitServiceRoute } from './target.js'

function trustedLocation(location: string) {
  return location.startsWith('/') && !location.startsWith('//') && !/[\\\s]/u.test(location)
}

async function callView(ctx: Context, operation: string, request: ViewRequest, signal?: AbortSignal) {
  const payload = encodeViewRequest(request)
  if (payload.byteLength > rpcPayloadLimit(operation)) throw new GatewayHttpError(413, 'View payload is too large')
  return ctx.models.publicView.resolve({ namespace: request.namespace, operation, payload }, { caller: null, signal })
}

// Existing Admin links keep /control/{service}/{path}; declared Control routes take precedence.
async function resolveView(ctx: Context, request: ViewRequest, signal?: AbortSignal) {
  try {
    return await callView(ctx, serviceRouteMethod(request.path), request, signal)
  } catch (error) {
    const missing =
      (error instanceof RpcError && error.code === 'NOT_FOUND') ||
      (error instanceof GatewayHttpError && error.status === 404)
    if (!missing || request.namespace !== adminNavigationService) throw error
    const source = `/${adminNavigationService}/`
    const slash = request.path.indexOf('/')
    if (!request.requestTarget.startsWith(source) || slash < 1) throw error
    const namespace = request.path.slice(0, slash)
    const path = request.path.slice(slash + 1)
    if (!namespaceSchema.safeParse(namespace).success) throw error
    const operation = serviceRouteMethod(path)
    const navigation = await listAdminNavigation(ctx.micro, { signal })
    if (!navigation.some(snapshot => snapshot.namespace === namespace && snapshot.entries.length > 0)) throw error
    const result = await callView(ctx, operation, { ...request, namespace, path }, signal)
    if (result.status === 400 || result.status === 404) return result
    if (result.status !== 200) return verifyAdminRedirect(result, `${source}${namespace}/`)

    const shell = await callView(ctx, 'overview', { ...request, path: 'overview' }, signal)
    if (shell.status !== 200) throw new RpcError('INTERNAL', 'Admin shell is unavailable')
    const slots = result.slots.map(slot => ({ ...slot, service: namespace }))
    return { ...result, layout: 'control' as const, slots: [...shell.slots, ...slots] }
  }
}

function verifyAdminRedirect(result: Extract<ViewResolution, { location: string }>, prefix: string) {
  const { location } = result
  const pathname = trustedLocation(location) ? new URL(location, 'http://control.internal').pathname : ''
  if (!pathname.startsWith(prefix) || pathname === prefix) {
    throw new RpcError('INTERNAL', 'Admin redirect must target a page inside the delegated service')
  }
  return result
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
      const data = {
        ...route,
        requestTarget,
        method: request.method,
        requestId: randomUUID(),
        headers: copyRequestHeaders(request.req.rawHeaders),
      }
      const result = await resolveView(ctx, data, signal)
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

      const delegated = route.namespace === adminNavigationService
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
  }
}
