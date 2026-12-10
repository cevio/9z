import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { ioredisFromConfig } from '@ainess/ioredis/config-center'
import { microListener, microWithRegistry } from '@ainess/micro'
import { models } from '@ainess/model'
import { registry, type RpcAddress } from '@ainess/registry-client'
import { authCenter, webAuthorizationInputs } from './protocol/authorization-protocol.js'
import { authCenterService } from './services/auth-center.service.js'
import continuationView from './services/continuation-view.service.js'

export function createAuthCenterApp(address: RpcAddress) {
  return defineApp({
    services: false,
    plugins: [
      use(registry, { address }),
      use(configCenter()),
      use(
        ioredisFromConfig({
          namespace: 'redis',
          paths: [['host'], ['port'], ['path'], ['startupNodes'], ['clusterOptions'], ['password']],
        }),
      ),
      authCenterService,
      continuationView,
      use(models, { directory: new URL('./models/', import.meta.url) }),
      use(
        microWithRegistry({
          services: [authCenter],
          controllers: {
            directory: new URL('./controllers/', import.meta.url),
            inject: [
              'models',
              'models.webAuthorization',
              'models.webAuthorization.logout',
              'models.webAuthorization.start',
              'models.webAuthorization.resolveContinuation',
              'continuationView',
              ...Object.keys(webAuthorizationInputs).map(action => `models.webAuthorization.${action}`),
            ],
          },
        }),
      ),
    ],
    entries: [use(microListener)],
  })
}
