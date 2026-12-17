import { siteBrand } from '@9z/home-shared/site-brand'
import { configProvider, publishBusinessConfigs } from '@9z/configs-shared'
import { users } from './protocol/configs.js'
import { publicHOMControllers } from '@9z/gateway-shared'
import { redisSubscription, typeormSubscription } from '@9z/service-start-shared'
import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { ioredisFromConfig } from '@ainess/ioredis/config-center'
import { microListener, microWithRegistry } from '@ainess/micro'
import { models } from '@ainess/model'
import { registry, type RpcAddress } from '@ainess/registry-client'
import { typeormFromConfig } from '@ainess/typeorm/config-center'
import { userPasskeyEntity } from './entities/user-passkey.js'
import { userScopeEntity } from './entities/user-scope.js'
import { userEntity } from './entities/user.js'
import { accountSchemas } from './models/account.model.js'
import { passkeySchemas } from './models/passkey.model.js'
import { publishAdminNavigation } from './services/admin-navigation.js'
import { userCenter } from '@9z/user-center-shared'

export function createUserCenterApp(address: RpcAddress) {
  return defineApp({
    services: new URL('./services/', import.meta.url),
    plugins: [
      use(registry, { address }),
      use(configCenter()),
      use(configProvider([users])),
      use(microWithRegistry({ services: [userCenter] })),
      use(siteBrand),
      use(
        publicHOMControllers({
          directory: new URL('./controllers/', import.meta.url),
          inject: [
            'siteBrand',
            'businessConfigs',
            'micro',
            'userCenterView',
            'userCenterSettings',
            'models',
            'models.userAccount',
            ...Object.keys(accountSchemas).map(operation => `models.userAccount.${operation}`),
            'scopeDirectory',
            'models.userPasskeys',
            ...Object.keys(passkeySchemas).map(operation => `models.userPasskeys.${operation}`),
            'models.userScopes',
            'models.userScopes.inspect',
            'models.userScopes.change',
            'models.userScopes.effective',
            'models.userProfile',
            'models.userProfile.getProfile',
            'models.userProfile.getAccount',
            'models.userProfile.isAdmin',
            'models.userProfile.listForAdmin',
            'models.userProfile.adminAccounts',
          ],
        }),
      ),
      use(ioredisFromConfig(redisSubscription)),
      use(typeormFromConfig(typeormSubscription), {
        type: 'postgres',
        entities: [userEntity, userScopeEntity, userPasskeyEntity],
        installExtensions: false,
      }),
      use(models, { directory: new URL('./models/', import.meta.url) }),
    ],
    entries: [use(microListener), use(publishBusinessConfigs), use(publishAdminNavigation)],
  })
}
