import type {} from '@ainess/http'
import type { Context } from '@deepseek-ai/cordis'
import { apiPrefix, uploadPrefix } from './target.js'

// Ainess decodes path parameters for matching. Micro paths are opaque, so the
// Controllers read originalUrl even when the matcher needs an escaped percent.
export const preserveGatewayTarget = {
  name: 'preserve-gateway-target',
  inject: ['http'],
  apply(ctx: Context) {
    ctx.http.use(async (request, next) => {
      const pathname = request.path
      if (!pathname.includes('%')) return next()
      if (pathname.startsWith('/-/') && !pathname.startsWith(apiPrefix) && !pathname.startsWith(uploadPrefix)) {
        return next()
      }

      let matchingPath = pathname
      try {
        decodeURIComponent(pathname)
      } catch {
        matchingPath = pathname.replaceAll('%', '%25')
      }
      if (matchingPath === pathname) return next()

      const original = request.req.url
      request.path = matchingPath
      try {
        await next()
      } finally {
        request.req.url = original
      }
    })
  },
}
