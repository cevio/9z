import { publicHOMControllers } from '@9z/gateway-shared'
import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { ioredisFromConfig } from '@ainess/ioredis/config-center'
import { microListener, microWithRegistry } from '@ainess/micro'
import { models } from '@ainess/model'
import { registry, type RpcAddress } from '@ainess/registry-client'
import { typeormFromConfig } from '@ainess/typeorm/config-center'
import { userEntity } from './entities/user.js'
import { accountSchemas } from './models/account.model.js'
import { publishAdminNavigation } from './services/admin-navigation.js'
import { userCenter } from '@9z/user-center-shared'

export function createUserCenterApp(address: RpcAddress) {
  return defineApp({
    services: new URL('./services/', import.meta.url),
    plugins: [
      use(registry, { address }),
      use(configCenter()),
      use(microWithRegistry({ services: [userCenter] })),
      use(
        publicHOMControllers({
          directory: new URL('./controllers/', import.meta.url),
          inject: [
            'micro',
            'userCenterAdminUsersView',
            'userCenterView',
            'models',
            'models.userAccount',
            ...Object.keys(accountSchemas).map(operation => `models.userAccount.${operation}`),
            'models.userProfile',
            'models.userProfile.getProfile',
            'models.userProfile.getAccount',
            'models.userProfile.isAdmin',
            'models.userProfile.listForAdmin',
          ],
        }),
      ),
      use(
        ioredisFromConfig({
          namespace: 'redis',
          paths: [['host'], ['port'], ['path'], ['startupNodes'], ['clusterOptions'], ['password']],
        }),
      ),
      use(
        typeormFromConfig({
          namespace: 'typeorm',
          paths: [
            ['type'],
            ['host'],
            ['port'],
            ['username'],
            ['password'],
            ['database'],
            ['url'],
            ['schema'],
            ['ssl'],
            ['synchronize'],
            ['installExtensions'],
          ],
        }),
        { type: 'postgres', entities: [userEntity], installExtensions: false },
      ),
      use(models, { directory: new URL('./models/', import.meta.url) }),
    ],
    entries: [use(microListener), use(publishAdminNavigation)],
  })
}
