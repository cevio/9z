import { siteBrand } from '@9z/home-shared/site-brand'
import { adminNavigationService } from '@9z/admin-shared'
import { publicHOMControllers } from '@9z/gateway-shared'
import { redisSubscription } from '@9z/service-start-shared'
import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { ioredisFromConfig } from '@ainess/ioredis/config-center'
import { microListener, microWithRegistry } from '@ainess/micro'
import { models } from '@ainess/model'
import { registry, type RpcAddress } from '@ainess/registry-client'
import { adminPageAccess } from './http/admin-page-access.js'
import { adminPageError } from './http/admin-page-error.js'
import { adminPageScope } from './http/admin-page-scope.js'
import { publishControlNavigation } from './services/front-navigation.js'

export function createAdminApp(address: RpcAddress) {
  return defineApp({
    services: new URL('./services/', import.meta.url),
    plugins: [
      use(registry, { address }),
      use(configCenter()),
      use(microWithRegistry({ services: [adminNavigationService] })),
      use(siteBrand),
      use(
        publicHOMControllers({
          directory: new URL('./controllers/', import.meta.url),
          authorizePage: adminPageAccess,
          renderPageError: adminPageError,
          scopePage: adminPageScope,
          inject: [
            'siteBrand',
            'controlShell',
            'micro',
            'models',
            'models.adminNavigation',
            'models.adminNavigation.publish',
            'models.adminNavigation.list',
            'models.adminNavigation.containsPage',
          ],
        }),
      ),
      use(ioredisFromConfig(redisSubscription)),
      use(models, { directory: new URL('./models/', import.meta.url) }),
    ],
    entries: [use(microListener), use(publishControlNavigation)],
  })
}
