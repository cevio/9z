import { Styles } from './styles.js'
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@9z/ui-shared/empty'
import { ControlShell } from '@9z/admin-server/layout'
import { adminPagePath } from '@9z/admin-shared'
import { resource, managementPath, type Menu } from '../protocol/routes.js'
import type { ManagementInput } from '../protocol/views.js'
import { Management } from './management.js'

export default function ManagementPage({ input }: { input: ManagementInput | { error: number } }) {
  if ('error' in input)
    return (
      <Empty data-ui-theme="control" className="min-h-svh">
        <Styles />
        <EmptyHeader>
          <EmptyTitle>{input.error} · 资源管理暂时不可用</EmptyTitle>
          <EmptyDescription>请稍后刷新重试。</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  const { shell, directory } = input
  const path = (menu: Menu) => adminPagePath(resource, managementPath(menu))
  return (
    <ControlShell {...shell}>
      <Styles />
      <Management
        key={directory.target}
        {...directory}
        paths={{ groups: path('groups'), categories: path('categories'), entries: path('entries') }}
      />
    </ControlShell>
  )
}
