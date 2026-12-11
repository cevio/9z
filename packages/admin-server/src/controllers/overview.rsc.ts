import { definePageController } from '@9z/gateway-shared'
import { controlOverviewTitle } from '../services/control-shell.service.js'
import { controlNavigationLinks } from '../views/navigation-links.js'

export default definePageController(ctx => ({ signal }) => {
  const target = ctx.controlShell.target()
  return {
    status: 200,
    title: controlOverviewTitle,
    target,
    async openStream() {
      const snapshots = await ctx.models.adminNavigation.list(null, { caller: null, signal })
      return ctx.controlShell.render({
        target,
        identifierPrefix: '0',
        input: { navigation: controlNavigationLinks(snapshots) },
        context: null,
        signal,
      })
    },
  }
})
