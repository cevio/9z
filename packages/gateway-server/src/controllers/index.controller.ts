import { joinCookieHeaders } from '@9z/gateway-shared'
import { getHttpRequestSignal } from '@ainess/http/request-signal'
import type { HttpControllerModule } from '@ainess/http/controllers'
import { copyRequestHeaders } from '../http/headers.js'
import { rpcHttpError } from '../http/http-error.js'
import { homeLayout } from '../views/layout.js'
import { pageClient } from '../views/rsc-host.js'
import homepage from './index.rsc.js'

const index: HttpControllerModule = ctx => {
  const render = homepage(ctx)
  return {
    method: 'GET',
    middlewares: [
      async request => {
        if (request.originalUrl.split('?', 1)[0] !== '/') return
        const signal = getHttpRequestSignal()
        try {
          const cookie = joinCookieHeaders(copyRequestHeaders(request.req.rawHeaders).cookie)
          const response = await render({ cookie, signal })
          await ctx.gatewayView.renderStream(request, response, { ...pageClient, path: '/', layout: homeLayout })
        } catch (error) {
          if (signal?.aborted) return
          const failure = rpcHttpError(error)
          if (!failure) throw error
          request.status = failure.status
        }
      },
    ],
  }
}

export default index
