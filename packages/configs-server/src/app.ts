import { configsService } from '@9z/configs-shared'
import { publicHOMControllers } from '@9z/gateway-shared'
import { typeormSubscription } from '@9z/service-start-shared'
import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { microListener, microWithRegistry } from '@ainess/micro'
import { models } from '@ainess/model'
import { registry, type RpcAddress } from '@ainess/registry-client'
import { typeormFromConfig } from '@ainess/typeorm/config-center'
import { configs, changes } from './entities/config.js'
import { publishAdminNavigation } from './services/admin-navigation.js'

export function createConfigsApp(address: RpcAddress) {
  return defineApp({
    services: new URL('./services/', import.meta.url),
    plugins: [
      use(registry, { address }),
      use(configCenter()),
      use(microWithRegistry({ services: [configsService] })),
      use(
        publicHOMControllers({
          directory: new URL('./controllers/', import.meta.url),
          inject: [
            'micro',
            'registryClient',
            'configChanges',
            'configsView',
            'models',
            'models.configDirectory',
            'models.configDirectory.list',
            'models.configDirectory.save',
            'models.configDirectory.register',
            'models.configDirectory.snapshot',
          ],
        }),
      ),
      use(typeormFromConfig(typeormSubscription), {
        type: 'postgres',
        entities: [configs, changes],
        installExtensions: false,
      }),
      use(models, { directory: new URL('./models/', import.meta.url) }),
    ],
    entries: [use(microListener), use(publishAdminNavigation)],
  })
}
