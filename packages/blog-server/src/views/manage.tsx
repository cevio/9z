import { ControlShell, type ControlShellProps } from '@9z/admin-server/layout'
import { adminPagePath } from '@9z/admin-shared'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { ButtonLink } from '@9z/ui-shared/button-link'
import type { ManagementData, ManagementProblem } from '../protocol/views.js'
import { blog, managePath } from '../protocol/routes.js'
import { ManagementList } from './management-list.js'

type Input = ControlShellProps & {
  content: ManagementData | ManagementProblem
  requestTarget: string
  activePath: string
}

export default function Manage({ input }: { input: Input }) {
  const { content, requestTarget, ...shell } = input
  if ('error' in content)
    return (
      <ControlShell {...shell}>
        <Alert variant="destructive">
          <AlertDescription>{content.error}</AlertDescription>
        </Alert>
        <ButtonLink className="self-start" variant="outline" href={content.recovery}>
          返回列表
        </ButtonLink>
      </ControlShell>
    )
  return (
    <ControlShell {...shell}>
      <ManagementList
        key={requestTarget}
        content={content}
        target={requestTarget}
        categoryPath={adminPagePath(blog, managePath('categories'))}
      />
    </ControlShell>
  )
}
