import { configProvider, publishBusinessConfigs } from '@9z/configs-shared'
import { site } from '@9z/home-shared/site'
import { homeService } from '@9z/home-shared'
import { redisSubscription, typeormSubscription } from '@9z/service-start-shared'
import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { ioredisFromConfig } from '@ainess/ioredis/config-center'
import { microListener, microWithRegistry } from '@ainess/micro'
import { models } from '@ainess/model'
import { registry, type RpcAddress } from '@ainess/registry-client'
import { typeormFromConfig } from '@ainess/typeorm/config-center'
import { layoutEntity, publicationEntity } from './entities/home.js'

export function createHomeApp(address: RpcAddress) {
  return defineApp({
    services: new URL('./services/', import.meta.url),
    plugins: [
      use(registry, { address }),
      use(configCenter()),
      use(configProvider([site])),
      use(
        microWithRegistry({
          services: [homeService],
          controllers: {
            directory: new URL('./controllers/', import.meta.url),
            inject: [
              'businessConfigs',
              'models',
              'models.frontNavigation',
              'models.homeLayout',
              'models.frontNavigation.publish',
              'models.frontNavigation.list',
              'models.homeLayout.read',
              'models.homeLayout.save',
              'homePageCache',
            ],
          },
        }),
      ),
      use(ioredisFromConfig(redisSubscription)),
      use(typeormFromConfig(typeormSubscription), {
        type: 'postgres',
        entities: [layoutEntity, publicationEntity],
        installExtensions: false,
      }),
      use(models, { directory: new URL('./models/', import.meta.url) }),
    ],
    entries: [use(microListener), use(publishBusinessConfigs)],
  })
}
