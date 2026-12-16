import { ambiguousAuthorization } from './headers.js'
import { createMicroEndpoint } from '@9z/mcp-shared/http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@9z/mcp-shared/config'
import type {} from '@ainess/http'

export function mountMCP() {
  return {
    name: 'gateway-mcp',
    inject: ['micro', 'http', 'mcpSettings', 'registryClient'],
    apply(ctx: Context) {
      const { origin } = ctx.mcpSettings.initial
      if (!origin) return
      const endpoint = createMicroEndpoint(origin, ctx.micro, ctx.registryClient.discovery)
      ctx.effect(() => () => endpoint.close())
      ctx.http.use(async (request, next) => {
        if (!endpoint.matches(request.path)) return next()
        if (ambiguousAuthorization(request.req.headersDistinct)) {
          request.status = 400
          return
        }
        request.respond = false
        await endpoint.node(request.req, request.res)
      })
    },
  }
}
