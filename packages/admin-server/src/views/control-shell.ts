import { type AdminNavigation, adminNavigationService, adminOverviewPath } from '@9z/admin-shared'
import { gatewayViewPath, normalizeGatewayViewPath } from '@9z/gateway-shared/paths'
import { type FrontNavigation, homeLinks } from '@9z/home-shared'
import type { UserAccount } from '@9z/user-center-shared/users'
import { createElement as h, type ReactElement, type ReactNode } from 'react'
import { ControlLayout } from './control-layout.js'
import { controlNavigationEntries } from './navigation-links.js'

const overview = gatewayViewPath(adminNavigationService, adminOverviewPath)

export interface ControlShellProps {
  siteName: string
  account: UserAccount
  navigation: readonly AdminNavigation[]
  frontNavigation: readonly FrontNavigation[]
  activePath?: string
  title?: string
  sidebarOpen: boolean
  secondary?: ReactNode
  children?: ReactNode
}

export function ControlShell({
  siteName,
  account,
  navigation,
  frontNavigation,
  activePath = overview,
  title,
  sidebarOpen,
  secondary,
  children,
}: ControlShellProps): ReactElement {
  return h(ControlLayout, {
    overview,
    siteName,
    siteLinks: homeLinks(frontNavigation.filter(item => item.namespace !== adminNavigationService)),
    account,
    navigation: controlNavigationEntries(navigation),
    activePath: normalizeGatewayViewPath(activePath),
    title,
    sidebarOpen,
    secondary,
    children,
  })
}
