import { adminNavigationService, adminOverviewPath } from '@9z/admin-shared'
import { gatewayViewPath } from '@9z/gateway-shared/paths'
import { createElement as h } from 'react'
import ControlNavigation from './control-navigation.js'
import type { NavigationLink } from './navigation-links.js'

export default function ControlShell({ input }: { input: { navigation: NavigationLink[] } }) {
  return h(ControlNavigation, {
    links: input.navigation,
    overview: gatewayViewPath(adminNavigationService, adminOverviewPath),
  })
}
