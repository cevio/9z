import { adminNavigationService } from '@9z/admin-shared'
import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { ioredisFromConfig } from '@ainess/ioredis/config-center'
import { microListener, microWithRegistry } from '@ainess/micro'
import { models } from '@ainess/model'
import { registry, type RpcAddress } from '@ainess/registry-client'
import { publishControlNavigation } from './services/front-navigation.js'

export function createAdminApp(address: RpcAddress) {
  return defineApp({
    services: new URL('./services/', import.meta.url),
    plugins: [
      use(registry, { address }),
      use(configCenter()),
      use(
        microWithRegistry({
          services: [adminNavigationService],
          controllers: {
            directory: new URL('./controllers/', import.meta.url),
            inject: [
              'controlShell',
              'models',
              'models.adminNavigation',
              'models.controlView',
              'models.adminNavigation.publish',
              'models.adminNavigation.list',
              'models.controlView.resolve',
            ],
          },
        }),
      ),
      use(
        ioredisFromConfig({
          namespace: 'redis',
          paths: [['host'], ['port'], ['path'], ['startupNodes'], ['clusterOptions']],
        }),
      ),
      use(models, { directory: new URL('./models/', import.meta.url) }),
    ],
    entries: [use(microListener), use(publishControlNavigation)],
  })
}
