import { listRscBuilds } from '@9z/rsc-shared/resolver'
import { maintainNavigation, reconcileHome } from '@9z/home-shared/publisher'
import { registerAdminNavigation } from '@9z/admin-shared'
import { galleries } from '../protocol/configs.js'
import type { Context } from '@deepseek-ai/cordis'
import { media, pages, managementPath, type Menu } from '../protocol/routes.js'

const title = '媒体'

export const publishNavigation = {
  name: 'publish-media-navigation',
  inject: ['micro', 'registryClient', 'mediaView'],
  apply(ctx: Context) {
    const { target } = ctx.mediaView.home
    maintainNavigation(ctx, signal =>
      reconcileHome(
        ctx.micro,
        target,
        () => [
          { id: media, title, path: 'library', order: 230 },
          ...Object.values(galleries).map(block => ({ ...block, rsc: target })),
        ],
        () => listRscBuilds(ctx.registryClient.discovery, media, signal),
        signal,
      ),
    )
    maintainNavigation(ctx, signal =>
      registerAdminNavigation(
        ctx.micro,
        {
          namespace: media,
          revision: 1,
          entries: [
            {
              id: media,
              title,
              icon: 'frame',
              order: 130,
              children: [child('uploads', 10), child('access', 20)],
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
