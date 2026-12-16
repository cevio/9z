import { mcpSettings } from '@9z/mcp-shared/config'
import { mountMCP } from './http/mcp.js'
import { maxHeaderSize } from 'node:http'
import { gatewayService } from '@9z/gateway-shared'
import { configCenter } from '@ainess/config-center-client'
import { defineApp, use } from '@ainess/framework'
import { http } from '@ainess/http'
import { httpListenerFromConfig } from '@ainess/http/config-center'
import { httpControllers } from '@ainess/http/controllers'
import { microListener, microWithRegistry } from '@ainess/micro'
import { registry, type RpcAddress } from '@ainess/registry-client'
import type { RscHostLayout } from '@ainess/rsc-host/browser'
import { gatewayIngress } from './http/ingress.js'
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
      use(microWithRegistry({ services: [gatewayService], controllers: { directory: controllerDirectory } })),
      use(http, { router: { maxParamLength: maxHeaderSize } }),
      use(preserveGatewayTarget),
      use(gatewaySettings),
      use(mcpSettings(gatewayService)),
      use(mountMCP()),
      use(gatewayIngress),
      use(gatewayWeb(options.views ?? [])),
      use(
        httpControllers({
          directory: controllerDirectory,
          inject: ['micro', 'gatewayIngress', 'gatewayView'],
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
