import { ControlShell } from '@9z/admin-server/layout'
import { type AdminNavigation, adminPagePath } from '@9z/admin-shared'
import { Empty, EmptyDescription } from '@9z/ui-shared/empty'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@9z/ui-shared/table'
import { userCenter, userCenterUsersListPath } from '@9z/user-center-shared'
import type { UserAccount } from '@9z/user-center-shared/users'
import type { AdminUserList } from '../models/user-profile.model.js'
import AdminUsersPagination from './admin-users-pagination.js'

const usersPath = adminPagePath(userCenter, userCenterUsersListPath)
const dateTime = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Shanghai',
})

interface AdminUsersPageProps {
  input: {
    account: UserAccount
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
    <ControlShell account={input.account} navigation={input.navigation} activePath={usersPath} title="用户列表">
      <section aria-labelledby="admin-users-title" className="flex min-w-0 flex-col gap-4">
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="admin-users-title" className="m-0 text-xl font-semibold tracking-tight">
            用户列表
          </h2>
          <p className="m-0 text-sm text-muted-foreground">共 {total} 位用户</p>
        </header>
        <Table
          containerClassName="rounded-lg border border-solid border-border"
          className="min-w-[32rem] border-collapse text-left"
        >
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead scope="col" className="h-auto px-4 py-3 text-muted-foreground">
                邮箱
              </TableHead>
              <TableHead scope="col" className="h-auto px-4 py-3 text-muted-foreground">
                昵称
              </TableHead>
              <TableHead scope="col" className="h-auto px-4 py-3 text-muted-foreground">
                角色
              </TableHead>
              <TableHead scope="col" className="h-auto px-4 py-3 text-muted-foreground">
                注册时间
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map(user => (
              <TableRow key={user.id}>
                <TableCell className="max-w-72 px-4 py-3 font-medium wrap-anywhere whitespace-normal">
                  {user.email}
                </TableCell>
                <TableCell className="max-w-48 px-4 py-3 wrap-anywhere whitespace-normal">
                  {user.nick_name ?? '未填写'}
                </TableCell>
                <TableCell className="px-4 py-3">{user.is_admin ? '管理员' : '普通用户'}</TableCell>
                <TableCell className="px-4 py-3 text-muted-foreground tabular-nums">
                  <time dateTime={user.created_at}>{dateTime.format(new Date(user.created_at))}</time>
                </TableCell>
              </TableRow>
            ))}
            {users.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="px-4 py-10">
                  <Empty className="p-0">
                    <EmptyDescription>此页没有用户。</EmptyDescription>
                  </Empty>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        <AdminUsersPagination page={page} pageCount={pageCount} previousPath={previousPath} nextPath={nextPath} />
      </section>
    </ControlShell>
  )
}
