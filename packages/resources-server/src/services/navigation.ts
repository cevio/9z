import { listRscBuilds } from '@9z/rsc-shared/resolver'
import { maintainNavigation, reconcileHome } from '@9z/home-shared/publisher'
import { registerAdminNavigation } from '@9z/admin-shared'
import type { Context } from '@deepseek-ai/cordis'
import { resource, pages, managementPath, type Menu } from '../protocol/routes.js'
declare module '@deepseek-ai/cordis' {
  interface Events {
    'resource/groups-changed'(): void
  }
}
export const publishNavigation = {
  name: 'publish-resource-navigation',
  inject: [
    'micro',
    'registryClient',
    'resourceView',
    'models',
    'models.resourceDirectory',
    'models.resourceDirectory.homeGroups',
  ],
  apply(ctx: Context) {
    const { target } = ctx.resourceView.home
    const refresh = maintainNavigation(ctx, signal =>
      reconcileHome(
        ctx.micro,
        target,
        async () => {
          const groups = await ctx.models.resourceDirectory.homeGroups({}, { caller: null, signal })
          return groups.map(({ id, name }) => ({ id, title: name, rsc: target }))
        },
        () => listRscBuilds(ctx.registryClient.discovery, resource, signal),
        signal,
      ),
    )
    ctx.on('resource/groups-changed', refresh)
    maintainNavigation(ctx, signal =>
      registerAdminNavigation(
        ctx.micro,
        {
          namespace: resource,
          revision: 3,
          entries: [
            {
              id: resource,
              title: '资源',
              icon: 'folder-open',
              order: 120,
              children: [child('groups', 10), child('categories', 20), child('entries', 30)],
            },
          ],
        },
        { signal },
      ),
    )
  },
}
function child(id: Menu, order: number) {
  return { id, title: pages[id], path: managementPath(id), order }
}
