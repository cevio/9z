import { adminPagePath } from '@9z/admin-shared'
import { resume, managementPath } from '../protocol/routes.js'
import { ControlShell } from '@9z/admin-server/layout'
import { TooltipProvider } from '@9z/ui-shared/tooltip'
import type { PageInput } from '../protocol/views.js'
import { Owner } from './owner.js'
import { ResumeReader } from './reader.js'
import { Management } from './management.js'
import { fromDocument } from './presentation.js'
import { StatePage } from './controls.js'
import { Styles, Retry } from './styles.js'

function content(input: PageInput) {
  switch (input.page) {
    case 'error':
      if (input.status === 404) return <StatePage title="分享已失效">请联系简历所有者获取新的分享链接。</StatePage>
      if (input.status === 403) return <StatePage title="无权访问">当前账号没有后台访问权限。</StatePage>
      return (
        <StatePage title="暂时无法读取简历" action={<Retry />}>
          服务暂时不可用，请稍后重试。
        </StatePage>
      )
    case 'read':
      return <ResumeReader doc={fromDocument(input.share.document)} theme={input.share.theme} code={input.code} />
    case 'manage': {
      const { shell, ...props } = input
      return (
        <ControlShell {...shell}>
          <Management
            key={input.menu + (input.resumeId ?? '')}
            input={{ ...props, sharesPath: adminPagePath(resume, managementPath('shares')) }}
          />
        </ControlShell>
      )
    }
    default:
      return (
        <Owner
          key={input.page + input.workspaceKey + (input.record?.id ?? '')}
          workspaceKey={input.workspaceKey}
          previewInitially={input.page === 'preview'}
          record={input.record}
          account={input.account}
        />
      )
  }
}
export default function Resume({ input }: { input: PageInput }) {
  return (
    <div data-resume={input.page === 'edit' || input.page === 'preview' ? 'owner' : input.page} data-ui-theme="site">
      <meta name="robots" content="noindex, nofollow" />
      <meta name="referrer" content="no-referrer" />
      <Styles />
      <TooltipProvider>{content(input)}</TooltipProvider>
    </div>
  )
}
