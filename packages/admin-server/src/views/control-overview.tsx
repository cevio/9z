import { configsService, settingsPath } from '@9z/configs-shared/definition'
import { adminPagePath, adminNavigationService, adminOverviewPath } from '@9z/admin-shared'
import { gatewayHomPath } from '@9z/gateway-shared/paths'
import { homeLinks, homeMemberProfile } from '@9z/home-shared'
import { ControlShell, type ControlShellProps } from './control-shell.js'
import HomeEditor, { type EditorProps } from './home-editor.js'

type OverviewInput = Pick<ControlShellProps, 'account' | 'navigation' | 'frontNavigation' | 'sidebarOpen'> &
  Omit<EditorProps, 'savePath' | 'viewer' | 'links'>

export default function ControlOverview({ input }: { input: OverviewInput }) {
  const { account, navigation, frontNavigation, sidebarOpen, ...editor } = input
  return (
    <ControlShell
      siteName={editor.site.name}
      account={account}
      navigation={navigation}
      frontNavigation={frontNavigation}
      sidebarOpen={sidebarOpen}
    >
      <HomeEditor
        key={editor.layout.revision}
        {...editor}
        links={homeLinks(frontNavigation)}
        viewer={homeMemberProfile(account)}
        settingsPath={adminPagePath(configsService, settingsPath)}
        savePath={gatewayHomPath(adminNavigationService, adminOverviewPath)}
      />
    </ControlShell>
  )
}
