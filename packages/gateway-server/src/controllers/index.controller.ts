import { getHttpRequestSignal } from '@ainess/http/request-signal'
import type { HttpControllerModule } from '@ainess/http/controllers'
import { homeLayout } from '../views/layout.js'
import type {} from '../models/front-navigation.model.js'
import { pageClient, toRenderSlot } from '../views/rsc-host.js'

const homepage: HttpControllerModule = ctx => ({
  method: 'GET',
  middlewares: [
    async request => {
      if (request.originalUrl.split('?', 1)[0] !== '/') return

      const signal = getHttpRequestSignal()
      const navigation = await ctx.models.frontNavigation.list(null, { caller: null, signal })
      const entries = navigation.flatMap(({ namespace, entries }) => entries.map(entry => ({ namespace, ...entry })))
      entries.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      const links = entries.flatMap(({ namespace, path, title }) => {
        if (
          namespace === '-' ||
          namespace === '~' ||
          path === undefined ||
          !path.replace(/^\//u, '').split(/[?#]/u, 1)[0]
        ) {
          return []
        }
        return [{ href: `/${namespace}${path.startsWith('/') ? '' : '/'}${path}`, title }]
      })
      const slots = entries.flatMap(({ namespace, rsc }) =>
        rsc && ctx.gatewayView.supports(rsc, namespace) ? [toRenderSlot({ target: rsc })] : [],
      )
      await ctx.gatewayView.renderPage(
        request,
        { slots, title: '个人网站', lang: 'zh-CN' },
        { ...pageClient, path: '/', layout: homeLayout(links) },
      )
    },
  ],
})

export default homepage
