import { resource } from './protocol/routes.js'
import { configProvider, publishBusinessConfigs } from '@9z/configs-shared'
import { homeSettings } from './protocol/configs.js'
import { siteBrand } from '@9z/home-shared/site-brand'
import { publicHOMControllers } from '@9z/gateway-shared'
import { typeormSubscription } from '@9z/service-start-shared'
import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { microListener, microWithRegistry } from '@ainess/micro'
import { models } from '@ainess/model'
import { registry, type RpcAddress } from '@ainess/registry-client'
import { typeormFromConfig } from '@ainess/typeorm/config-center'
import { resourceEntities } from './entities/directory.js'
import { scopedPage, pageError } from './http/pages.js'
import directory from './models/directory.model.js'
import management from './models/management.model.js'
import { publishNavigation } from './services/navigation.js'

const controllerDirectory = new URL('./controllers/', import.meta.url)
const operations = [directory, management].flatMap(model => {
  const key = `models.${model.name}`
  return [key, ...Object.keys(model.methods).map(operation => `${key}.${operation}`)]
})

export function createResourcesApp(address: RpcAddress) {
  return defineApp({
    services: new URL('./services/', import.meta.url),
    plugins: [
      use(registry, { address }),
      use(configCenter()),
      use(microWithRegistry({ services: [resource] })),
      use(configProvider([homeSettings])),
      use(siteBrand),
      use(
        publicHOMControllers({
          directory: controllerDirectory,
          scopePage: scopedPage,
          renderPageError: pageError,
          inject: ['siteBrand', 'businessConfigs', 'micro', 'resourceView', 'models', ...operations],
        }),
      ),
      use(typeormFromConfig(typeormSubscription), {
        type: 'postgres',
        entities: [...resourceEntities],
        uuidExtension: 'pgcrypto',
        installExtensions: false,
      }),
      use(models, { directory: new URL('./models/', import.meta.url) }),
    ],
    entries: [use(microListener), use(publishBusinessConfigs), use(publishNavigation)],
  })
}
