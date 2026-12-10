import { AuthorizationScene } from '@9z/auth-center-shared/scene'
import { publicHOMControllers } from '@9z/gateway-shared'
import { userCenterLoginEntry } from '@9z/user-center-shared'
import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { ioredisFromConfig } from '@ainess/ioredis/config-center'
import { microListener, microWithRegistry } from '@ainess/micro'
import { models } from '@ainess/model'
import { registry, type RpcAddress } from '@ainess/registry-client'
import { createWebAuthorizationAdapter } from './adapters/web-authorization-adapter.js'
import {
  type AuthorizationStartHandler,
  createAuthorizationStarts,
  createWebAuthorizationStart,
  type LoginEntry,
} from './http/authorization-start.js'
import { authCenter, webAuthorizationInputs } from '@9z/auth-center-shared'
import { createAuthCenterService } from './services/auth-center.service.js'
import continuationView from './services/continuation-view.service.js'

export function createAuthCenterApp(
  address: RpcAddress,
  {
    loginEntry = userCenterLoginEntry,
    authorizationStarts,
  }: { loginEntry?: LoginEntry; authorizationStarts?: Readonly<Record<string, AuthorizationStartHandler>> } = {},
) {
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
      createAuthCenterService({
        createWebAdapter: store => createWebAuthorizationAdapter(store, loginEntry.path),
        submitPath: loginEntry.submitPath,
      }),
      createAuthorizationStarts({
        [AuthorizationScene.Web]: createWebAuthorizationStart(loginEntry),
        ...authorizationStarts,
      }),
      continuationView,
      use(models, { directory: new URL('./models/', import.meta.url) }),
      use(microWithRegistry({ services: [authCenter] })),
      use(
        publicHOMControllers({
          directory: new URL('./controllers/', import.meta.url),
          inject: [
            'models',
            'models.webAuthorization',
            'models.webAuthorization.logout',
            'models.webAuthorization.start',
            'models.webAuthorization.resolveContinuation',
            'authorizationStarts',
            'continuationView',
            ...Object.keys(webAuthorizationInputs).map(action => `models.webAuthorization.${action}`),
          ],
        }),
      ),
    ],
    entries: [use(microListener)],
  })
}
