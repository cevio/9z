import { siteBrand } from '@9z/home-shared/site-brand'
import { mcpOAuth } from '@9z/mcp-shared'
import { mcpSettings } from '@9z/mcp-shared/config'
import { AuthorizationScene } from '@9z/auth-center-shared/scene'
import { gatewayService, publicHOMControllers } from '@9z/gateway-shared'
import { userCenterLoginEntry } from '@9z/user-center-shared'
import { redisSubscription } from '@9z/service-start-shared'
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
  createMcpStart,
  type LoginEntry,
} from './http/authorization-start.js'
import { authCenter, webAuthorizationInputs } from '@9z/auth-center-shared'
import { createAuthCenterService } from './services/auth-center.service.js'
import continuationView from './services/continuation-view.service.js'
import webSessionSettings from './services/web-session-settings.service.js'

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
      use(mcpSettings(gatewayService)),
      use(ioredisFromConfig(redisSubscription)),
      webSessionSettings,
      createAuthCenterService({
        createWebAdapter: (store, cookieDomain) => createWebAuthorizationAdapter(store, loginEntry.path, cookieDomain),
        submitPath: loginEntry.submitPath,
      }),
      createAuthorizationStarts({
        [AuthorizationScene.MCP]: createMcpStart(loginEntry),
        [AuthorizationScene.Web]: createWebAuthorizationStart(loginEntry),
        ...authorizationStarts,
      }),
      continuationView,
      use(models, { directory: new URL('./models/', import.meta.url) }),
      use(microWithRegistry({ services: [authCenter] })),
      use(siteBrand),
      use(
        mcpOAuth(
          ctx => (command, signal) => ctx.models.oauth.protocol(command, { signal, caller: null }),
          ['models', 'models.oauth', 'models.oauth.protocol'],
        ),
      ),
      use(
        publicHOMControllers({
          directory: new URL('./controllers/', import.meta.url),
          inject: [
            'siteBrand',
            'models',
            'models.oauth',
            'models.oauth.start',
            'models.oauth.display',
            'mcpOAuth',
            'models.oauth.access',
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
