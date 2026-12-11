import { getHttpRequestSignal } from '@ainess/http/request-signal'
import type { HttpControllerModule } from '@ainess/http/controllers'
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
        const response = await render({ signal: getHttpRequestSignal() })
        await ctx.gatewayView.renderStream(request, response, { ...pageClient, path: '/', layout: homeLayout })
      },
    ],
  }
}

export default index
