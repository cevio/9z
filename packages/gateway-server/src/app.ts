import { maxHeaderSize } from 'node:http'
import { frontNavigationService } from '@9z/gateway-shared'
import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { http } from '@ainess/http'
import { httpListenerFromConfig } from '@ainess/http/config-center'
import { httpControllers } from '@ainess/http/controllers'
import { ioredisFromConfig } from '@ainess/ioredis/config-center'
import { microListener, microWithRegistry } from '@ainess/micro'
import { models } from '@ainess/model'
import { registry, type RpcAddress } from '@ainess/registry-client'
import type { RscHostLayout } from '@ainess/rsc-host/browser'
import { createGatewayIngress } from './http/ingress.js'
import { preserveGatewayTarget } from './http/route-matching.js'
import { gatewaySettings } from './settings.js'
import { gatewayWeb } from './views/rsc-host.js'

const controllerDirectory = new URL('./controllers/', import.meta.url)

export interface GatewayViewMount {
  readonly namespace: string
  readonly layout: {
    readonly render: RscHostLayout
    /** A browser entry that hydrates pages rendered with this layout. */
    readonly clientEntry: string
    readonly directPaths: readonly string[]
  }
}

export function createGatewayApp(address: RpcAddress, options: { readonly views?: readonly GatewayViewMount[] } = {}) {
  return defineApp({
    services: false,
    plugins: [
      use(registry, { address }),
      use(configCenter()),
      use(
        microWithRegistry({
          services: [frontNavigationService],
          controllers: {
            directory: controllerDirectory,
            inject: [
              'models',
              'models.frontNavigation',
              'models.frontNavigation.publish',
              'models.frontNavigation.list',
            ],
          },
        }),
      ),
      use(
        ioredisFromConfig({
          namespace: 'redis',
          paths: [['host'], ['port'], ['path'], ['startupNodes'], ['clusterOptions'], ['password']],
        }),
      ),
      use(http, { router: { maxParamLength: maxHeaderSize } }),
      use(preserveGatewayTarget),
      use(models, { directory: new URL('./models/', import.meta.url) }),
      use(gatewaySettings),
      use(createGatewayIngress()),
      use(gatewayWeb(options.views ?? [])),
      use(
        httpControllers({
          directory: controllerDirectory,
          inject: [
            'micro',
            'gatewayIngress',
            'gatewayView',
            'models',
            'models.frontNavigation',
            'models.frontNavigation.list',
          ],
        }),
      ),
    ],
    entries: [
      use(microListener),
      use(
        httpListenerFromConfig({
          namespace: 'gateway',
          paths: [
            ['http', 'port'],
            ['http', 'shutdownTimeoutMs'],
          ],
        }),
        {
          host: '127.0.0.1',
        },
      ),
    ],
  })
}
