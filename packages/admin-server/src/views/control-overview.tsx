import { adminNavigationService, adminOverviewPath } from '@9z/admin-shared'
import { gatewayHomPath } from '@9z/gateway-shared/paths'
import { ControlShell, type ControlShellProps } from './control-shell.js'
import HomeEditor, { type EditorProps } from './home-editor.js'

type OverviewInput = Pick<ControlShellProps, 'account' | 'navigation'> & Omit<EditorProps, 'savePath'>

export default function ControlOverview({ input }: { input: OverviewInput }) {
  const { account, navigation, ...editor } = input
  return (
    <ControlShell account={account} navigation={navigation}>
      <HomeEditor
        key={editor.layout.revision}
        {...editor}
        savePath={gatewayHomPath(adminNavigationService, adminOverviewPath)}
      />
    </ControlShell>
  )
}
