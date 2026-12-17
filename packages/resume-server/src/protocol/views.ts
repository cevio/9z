import type { ControlShellProps } from '@9z/admin-server/layout'
import type { ResumeRecord, SharedResume, AdminList } from './contracts.js'
import type { Menu } from './routes.js'

export type PageInput =
  | {
      page: 'edit' | 'preview'
      workspaceKey: string
      record: ResumeRecord | null
      account: import('@9z/home-shared').HomeAccount
    }
  | { page: 'read'; share: SharedResume; code: string }
  | { page: 'manage'; menu: Menu; shell: ControlShellProps; list: AdminList; resumeId?: string }
  | { page: 'error'; status: number }
