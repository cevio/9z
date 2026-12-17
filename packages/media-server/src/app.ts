import { media } from './protocol/routes.js'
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
import { Grant, Item, Link, Tag, Upload, Volume } from './entities/media.js'
import { pageError } from './http/pages.js'
import library from './models/library.model.js'
import { maintenance } from './services/maintenance.js'
import management from './models/management.model.js'
import { publishNavigation } from './services/navigation.js'

const controllerDirectory = new URL('./controllers/', import.meta.url)
const operations = [library, management].flatMap(model => {
  const key = `models.${model.name}`
  return [key, ...Object.keys(model.methods).map(operation => `${key}.${operation}`)]
})

export function createMediaApp(address: RpcAddress) {
  return defineApp({
    services: new URL('./services/', import.meta.url),
    plugins: [
      use(registry, { address }),
      use(configCenter()),
      use(microWithRegistry({ services: [media] })),
      use(configProvider([homeSettings])),
      use(siteBrand),
      use(
        publicHOMControllers({
          directory: controllerDirectory,
          renderPageError: pageError,
          inject: ['siteBrand', 'businessConfigs', 'micro', 'mediaView', 'models', ...operations],
        }),
      ),
      use(typeormFromConfig(typeormSubscription), {
        type: 'postgres',
        entities: [Grant, Item, Link, Tag, Upload, Volume],
        uuidExtension: 'pgcrypto',
        installExtensions: false,
      }),
      use(models, { directory: new URL('./models/', import.meta.url) }),
    ],
    entries: [use(maintenance), use(microListener), use(publishBusinessConfigs), use(publishNavigation)],
  })
}
