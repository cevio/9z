import type { MicroControllerModule } from '@ainess/micro/controllers'
import { createRscRpcMethod } from '@ainess/rsc/micro'
import { controlNavigationLinks } from '../../views/navigation-links.js'

const render: MicroControllerModule = ctx =>
  createRscRpcMethod({
    async render(request) {
      const snapshots = await ctx.models.adminNavigation.list(null, { caller: null, signal: request.signal })
      return ctx.controlShell.render({ ...request, input: { navigation: controlNavigationLinks(snapshots) } })
    },
  })

export default render
