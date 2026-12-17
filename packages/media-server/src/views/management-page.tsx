import { ControlShell } from '@9z/admin-server/layout'
import type { BackInput } from '../protocol/views.js'
import { MediaSession } from './session.js'
import { Management } from './management.js'
import { Styles } from './styles.js'

export default function ManagementPage({ input }: { input: BackInput }) {
  const { shell, access, ...page } = input
  return (
    <MediaSession key={[access.userId, page.menu].join('-')} access={access}>
      <Styles />
      <ControlShell {...shell}>
        <Management {...page} />
      </ControlShell>
    </MediaSession>
  )
}
