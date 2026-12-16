import { ControlShell } from '@9z/admin-server/layout'
import { type AdminNavigation, adminPagePath } from '@9z/admin-shared'
import { Badge } from '@9z/ui-shared/badge'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@9z/ui-shared/empty'
import { userCenter, userCenterUsersListPath } from '@9z/user-center-shared'
import type { UserAccount } from '@9z/user-center-shared/users'
import UsersRound from 'lucide-react/icons/users-round'
import type { AdminUserList } from '../models/user-profile.model.js'
import AdminUserCard from './admin-user-card.js'
import AdminUsersPagination from './admin-users-pagination.js'

const usersPath = adminPagePath(userCenter, userCenterUsersListPath)

interface AdminUsersPageProps {
  input: {
    account: UserAccount
    actorId: string
    navigation: readonly AdminNavigation[]
    list: AdminUserList
  }
}

export default function AdminUsersPage({ input }: AdminUsersPageProps) {
  const { users, page, pageSize, total } = input.list
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const previousPath = page > 1 ? `${usersPath}?page=${Math.min(page - 1, pageCount)}` : undefined
  const nextPath = page < pageCount ? `${usersPath}?page=${page + 1}` : undefined

  return (
    <ControlShell account={input.account} navigation={input.navigation} activePath={usersPath} title="用户">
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
                  key={`${user.id}:${user.forbidden}`}
                  user={user}
                  isCurrentUser={user.id === input.actorId}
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
          <AdminUsersPagination page={page} pageCount={pageCount} previousPath={previousPath} nextPath={nextPath} />
        </section>
      </div>
    </ControlShell>
  )
}
