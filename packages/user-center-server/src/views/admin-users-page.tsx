import { ControlShell, type ControlShellProps } from '@9z/admin-server/layout'
import { AdminPagination } from '@9z/admin-server/pagination'
import { adminPagePath } from '@9z/admin-shared'
import { Badge } from '@9z/ui-shared/badge'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@9z/ui-shared/empty'
import { userCenter, userCenterUsersListPath } from '@9z/user-center-shared'
import UsersRound from 'lucide-react/icons/users-round'
import type { AdminUserList } from '../models/user-profile.model.js'
import AdminUserCard from './admin-user-card.js'

const usersPath = adminPagePath(userCenter, userCenterUsersListPath)

interface AdminUsersPageProps {
  input: Pick<ControlShellProps, 'siteName' | 'sidebarOpen' | 'account' | 'navigation' | 'frontNavigation'> & {
    actorId: string
    list: AdminUserList
    limit?: number
  }
}

export default function AdminUsersPage({ input: { actorId, list, limit, ...shell } }: AdminUsersPageProps) {
  const { users, page, pageSize, total } = list
  const target = limit ? `${usersPath}?limit=${limit}` : usersPath

  return (
    <ControlShell {...shell} activePath={usersPath} title="用户">
      <div className="@container/users min-w-0 flex-1">
        <section aria-labelledby="admin-users-title" className="min-w-0 pt-0 pb-6 @min-[56rem]/users:pt-2">
          <header className="mb-5 flex min-h-9 items-center gap-2.5">
            <h2 id="admin-users-title" className="m-0 text-xl font-semibold tracking-tight">
              用户列表
            </h2>
            <Badge variant="secondary" className="tabular-nums" aria-label={`共 ${total} 位用户`}>
              {total}
            </Badge>
          </header>
          {users.length ? (
            <div
              className="grid min-w-0 grid-cols-1 gap-4
                @min-[38rem]/users:grid-cols-2 @min-[58rem]/users:grid-cols-3
                @min-[78rem]/users:grid-cols-4 @min-[98rem]/users:grid-cols-5 @min-[118rem]/users:grid-cols-6"
            >
              {users.map(user => (
                <AdminUserCard
                  key={`${user.id}:${user.forbidden}:${user.level}`}
                  user={user}
                  isCurrentUser={user.id === actorId}
                />
              ))}
            </div>
          ) : (
            <Empty className="min-h-80 border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <UsersRound aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>暂无用户</EmptyTitle>
                <EmptyDescription>此页没有用户。</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          <div className="mt-4">
            <AdminPagination label="用户列表分页" target={target} page={page} pageSize={pageSize} total={total} />
          </div>
        </section>
      </div>
    </ControlShell>
  )
}
