import { type AdminNavigation, adminNavigationService, adminOverviewPath } from '@9z/admin-shared'
import { gatewayViewPath, normalizeGatewayViewPath } from '@9z/gateway-shared/paths'
import type { UserAccount } from '@9z/user-center-shared/users'
import { createElement as h, type ReactElement, type ReactNode } from 'react'
import { ControlLayout } from './control-layout.js'
import { controlNavigationEntries } from './navigation-links.js'

const overview = gatewayViewPath(adminNavigationService, adminOverviewPath)

export interface ControlShellProps {
  account: UserAccount
  navigation: readonly AdminNavigation[]
  activePath?: string
  title?: string
  children?: ReactNode
}

export function ControlShell({
  account,
  navigation,
  activePath = overview,
  title = '总览',
  children,
}: ControlShellProps): ReactElement {
  return h(ControlLayout, {
    overview,
    account,
    navigation: controlNavigationEntries(navigation),
    activePath: normalizeGatewayViewPath(activePath),
    title,
    children,
  })
}

export default function ControlOverview({
  input,
}: {
  input: Pick<ControlShellProps, 'account' | 'navigation'>
}): ReactElement {
  return h(ControlShell, input)
}
