import { adminNavigationService, adminOverviewPath } from '@9z/admin-shared'
import { registryAddressFromEnv } from '@9z/service-start-shared'
import type { RpcAddress } from '@ainess/registry-client'
import { createGatewayApp } from './app.js'
import { pageClient } from './views/rsc-host.js'
import { adminSiteLayout } from './views/site-layouts.js'

export function createWebsiteGateway(address: RpcAddress) {
  return createGatewayApp(address, {
    views: [
      {
        namespace: adminNavigationService,
        layout: {
          render: adminSiteLayout.render,
          clientEntry: `${pageClient.clientEntry}?${new URLSearchParams({ layout: adminSiteLayout.id })}`,
          directPaths: [adminOverviewPath],
        },
      },
    ],
  })
}

export default createWebsiteGateway(registryAddressFromEnv())
