'use client'
import { useEffect, useState } from 'react'
import { AdminPagination } from '@9z/admin-server/pagination'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Badge } from '@9z/ui-shared/badge'
import { Table, TableHeader, TableHead, TableBody, TableCell, TableRow } from '@9z/ui-shared/table'
import { Empty, EmptyHeader, EmptyTitle, EmptyMedia, EmptyDescription } from '@9z/ui-shared/empty'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from '@9z/ui-shared/dropdown-menu'
import Plus from 'lucide-react/icons/plus'
import Pencil from 'lucide-react/icons/pencil'
import Users from 'lucide-react/icons/users'
import ExternalLink from 'lucide-react/icons/external-link'
import FolderOpen from 'lucide-react/icons/folder-open'
import Link2 from 'lucide-react/icons/link-2'
import Ellipsis from 'lucide-react/icons/ellipsis'
import Eye from 'lucide-react/icons/eye'
import Info from 'lucide-react/icons/info'
import Trash2 from 'lucide-react/icons/trash-2'
import Power from 'lucide-react/icons/power'
import FileText from 'lucide-react/icons/file-text'
import Images from 'lucide-react/icons/images'
import { pages, projectPath, categoryPath, type Menu } from '../protocol/routes.js'
import { canEdit, canDelete, permissions } from '../protocol/permissions.js'
import { MAX_PROJECT_CATEGORIES } from '../protocol/schema.js'
import type { DirectoryData, Row, Group } from '../protocol/views.js'
import { Confirm, Pick, SearchBox } from './controls.js'
import { Editor } from './editor.js'
import { Members } from './members.js'
import { request, message, RequestError } from './request.js'

type Props = DirectoryData & { paths: Record<Menu, string> }
type Change = { row: Row; group: Group; remove: boolean }
type Edit = { row?: Row; group?: Group; readonly: boolean }
const label = (row: Row) => ('title' in row ? row.title : row.name)
function Cover({ url }: { url: string | null }) {
  const [broken, setBroken] = useState(false)
  return url && !broken ? (
    <img
      ref={image => {
        if (image?.complete && !image.naturalWidth) setBroken(true)
      }}
      src={url}
      alt=""
      className="h-12 w-8 shrink-0 rounded object-cover"
      onError={() => setBroken(true)}
    />
  ) : (
    <Link2 className="size-5 shrink-0 text-muted-foreground" />
  )
}
function reference(row: Row, group: Group) {
  return 'themeColor' in row ? { id: row.id } : { id: row.id, projectId: group.id }
}
export function Management({
  menu,
  groups,
  list,
  categories,
  projectId,
  categoryId,
  target,
  paths,
  superAdmin,
  query,
}: Props) {
  const current = groups.find(g => g.id === projectId)
  const [q, setQ] = useState(query)
  const [members, setMembers] = useState<Group>()
  const [editing, setEditing] = useState<Edit>()
  const [check, setCheck] = useState<Change>()
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState(false)
  useEffect(() => setReady(true), [])
  const busy = !ready || pending
  const [error, setError] = useState('')
  const [blocked, setBlocked] = useState<{ projectId: string; categoryId?: string }>()
  const root = pages[menu]
  const isGroup = menu === 'groups'
  const isCategory = menu === 'categories'
  const mayCreate = isGroup ? superAdmin : current && canEdit(current.permissions, menu, false)
  const limited = isCategory && categories.length >= MAX_PROJECT_CATEGORIES
  const needsCategory = menu === 'entries' && !categories.length
  const subtitle = isGroup
    ? superAdmin
      ? '创建大组，管理展示设置和成员权限。'
      : '这里只列出你有权查看的大组。'
    : superAdmin
      ? '超级管理员'
      : current?.permissions.map(key => permissions[key]).join('、')
  function destination(next: Menu, pid: string, cid?: string, keyword?: string) {
    const params = new URLSearchParams({ projectId: pid })
    if (cid && cid !== 'all') params.set('categoryId', cid)
    if (keyword) params.set('q', keyword)
    return `${paths[next]}?${params}`
  }
  async function open(row: Row, group: Group) {
    if (busy) return
    setPending(true)
    setError('')
    setBlocked(undefined)
    try {
      const fresh = await request<Row>(`${menu}/read`, reference(row, group))
      setEditing({ row: fresh, group, readonly: !canEdit(group.permissions, menu, fresh.enabled) })
    } catch (e) {
      setError(message(e))
    } finally {
      setPending(false)
    }
  }
  async function change({ row, group, remove }: Change) {
    if (busy) return
    setPending(true)
    setError('')
    setBlocked(undefined)
    const ref = reference(row, group)
    try {
      if (remove) {
        await request(`${menu}/delete`, ref)
        try {
          await request(`${menu}/read`, ref)
          throw new Error('Delete not confirmed')
        } catch (error) {
          if (!(error instanceof RequestError && error.status === 404)) throw error
        }
      } else {
        await request(`${menu}/update`, { ...ref, enabled: !row.enabled })
        const saved = await request<Row>(`${menu}/read`, ref)
        if (saved.enabled === row.enabled) throw new Error('Status changed')
      }
      window.location.reload()
    } catch (e) {
      setPending(false)
      if (remove && e instanceof RequestError && e.status === 409) {
        setBlocked({ projectId: group.id, categoryId: isCategory ? row.id : undefined })
      }
      setError(message(e))
    }
  }
  const category = (id: string) => categories.find(c => c.id === id)
  const columns = isGroup ? ['展示方式', '每类预览'] : isCategory ? ['说明'] : ['所属分类', '入口数']
  return (
    <div className="grid min-w-0 gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-2">
            <h2 className="m-0 text-2xl font-semibold tracking-tight">{root}</h2>
            <Badge variant="secondary">{list.total}</Badge>
          </div>
          <p className="m-0 text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {mayCreate && (
          <Button
            onClick={() => setEditing({ group: current, readonly: false })}
            disabled={needsCategory || limited || busy}
          >
            <Plus data-icon="inline-start" />
            {isGroup ? '新建大组' : `新增${root}`}
          </Button>
        )}
      </div>
      {!isGroup && current && (
        <fieldset disabled={busy} className="flex min-w-0 flex-wrap items-center gap-3">
          <div className="max-w-full sm:max-w-64">
            <Pick
              label="当前大组"
              options={groups}
              value={current.id}
              onChange={key => window.location.assign(destination(menu, key))}
            />
          </div>
          {!isCategory && (
            <>
              <Pick
                label="筛选分类"
                options={[{ id: 'all', name: '全部分类' }, ...categories]}
                value={categoryId ?? 'all'}
                onChange={id => window.location.assign(destination(menu, current.id, id, q))}
              />
              <form
                className="flex max-w-full items-center gap-2"
                onSubmit={e => {
                  e.preventDefault()
                  window.location.assign(destination(menu, current.id, categoryId, q))
                }}
              >
                <SearchBox label="搜索标题或说明" value={q} onChange={setQ} />
                <Button variant="outline" type="submit">
                  搜索
                </Button>
              </form>
            </>
          )}
          {current.enabled && (
            <ButtonLink
              variant="ghost"
              size="sm"
              href={projectPath(current.slug)}
              target="_blank"
              rel="noopener noreferrer"
            >
              查看前台
              <ExternalLink data-icon="inline-end" />
            </ButtonLink>
          )}
        </fieldset>
      )}
      {!isGroup && (!current?.enabled || limited || needsCategory) && (
        <Alert>
          <Info />
          <AlertDescription>
            {!current
              ? '请先建立大组。'
              : limited
                ? '该组已达 64 个分类的上限，停用分类也计入总数。'
                : needsCategory
                  ? '该组尚无分类，请先添加分类。'
                  : '当前大组已停用，组内内容在前台不可见。'}
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>
            {error}
            {blocked && (
              <Button
                variant="link"
                onClick={() =>
                  window.location.assign(
                    destination(isGroup ? 'categories' : 'entries', blocked.projectId, blocked.categoryId),
                  )
                }
              >
                {isGroup ? '管理下级分类' : '管理下级资源'}
              </Button>
            )}
            <Button variant="link" onClick={() => location.reload()}>
              重新读取
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {!list.items.length ? (
        <Empty className="border border-border py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FolderOpen />
            </EmptyMedia>
            <EmptyTitle>{query ? '没有匹配的资源' : `暂无${root}`}</EmptyTitle>
            <EmptyDescription>
              {query ? '请更换筛选条件。' : isGroup ? '在这里管理资源目录。' : '请检查所选大组。'}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="@container/list min-w-0 overflow-hidden rounded-xl border border-solid border-border">
          <Table className="table-fixed border-collapse">
            <TableHeader className="@max-[52rem]/list:hidden">
              <TableRow className="bg-muted/50">
                <TableHead className="pl-5">{root}</TableHead>
                {columns.map(name => (
                  <TableHead key={name} className={isCategory ? 'w-[22%]' : 'w-28'}>
                    {name}
                  </TableHead>
                ))}
                <TableHead className="w-15">排序</TableHead>
                <TableHead className="w-21">状态</TableHead>
                <TableHead className={isGroup && superAdmin ? 'w-55 pr-5 text-right' : 'w-30 pr-5 text-right'}>
                  操作
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.items.map(row => {
                const group = current ?? groups.find(g => g.id === row.id)
                if (!group) throw new Error('缺少资源所属大组')
                const grants = group.permissions
                const editable = canEdit(grants, menu, row.enabled)
                const removable = isGroup ? superAdmin : canDelete(grants, row.enabled)
                const info = () => void open(row, group)
                const name = label(row)
                const cat = 'categoryId' in row ? category(row.categoryId) : undefined
                const cells =
                  'themeColor' in row
                    ? [row.supportsImages ? '海报' : '文字', `${row.previewLimit} 条`]
                    : 'links' in row
                      ? [cat?.name, `${row.links.length} 个入口`]
                      : [row.description || '—']
                const sub =
                  'links' in row
                    ? row.description || row.links[0].label
                    : 'projectId' in row
                      ? `${projectPath(group.slug)}/${row.slug}`
                      : projectPath(row.slug)
                const hidden = !isGroup && (!group.enabled || cat?.enabled === false)
                const url =
                  'slug' in row && row.enabled && !hidden
                    ? isGroup
                      ? projectPath(row.slug)
                      : categoryPath(group.slug, row.slug)
                    : null
                const next = isGroup
                  ? destination('categories', group.id)
                  : isCategory
                    ? destination('entries', group.id, row.id)
                    : null
                const nameClass = 'h-auto min-w-0 shrink p-0 text-left max-sm:min-h-7'
                return (
                  <TableRow key={row.id}>
                    <TableCell className="p-3 pl-4 whitespace-normal @min-[52rem]/list:pl-5">
                      <div className="flex items-center gap-3">
                        {'themeColor' in row ? (
                          <div
                            className="grid size-10 shrink-0 place-items-center rounded-lg"
                            style={{ color: row.themeColor, background: `${row.themeColor}16` }}
                          >
                            {row.supportsImages ? <Images className="size-5" /> : <FileText className="size-5" />}
                          </div>
                        ) : 'coverUrl' in row ? (
                          <Cover key={row.coverUrl} url={row.coverUrl} />
                        ) : (
                          <FolderOpen className="size-5 shrink-0 text-muted-foreground" />
                        )}
                        <div className="flex min-w-0 flex-col items-start gap-1">
                          <div className="flex w-full min-w-0 items-center gap-2">
                            {next ? (
                              <ButtonLink variant="link" className={nameClass} href={next}>
                                <span className="truncate">{name}</span>
                              </ButtonLink>
                            ) : (
                              <Button variant="link" className={nameClass} onClick={info} disabled={busy}>
                                <span className="truncate">{name}</span>
                              </Button>
                            )}
                            {'badge' in row && row.badge && (
                              <Badge variant="secondary" className="max-w-22 truncate">
                                {row.badge}
                              </Badge>
                            )}
                          </div>
                          <div className="max-w-full truncate text-xs text-muted-foreground" title={sub}>
                            {sub}
                          </div>
                          <span className="text-xs text-muted-foreground @min-[52rem]/list:hidden">
                            {cells.join(' · ')} · {row.enabled ? '已启用' : '已停用'}
                            {hidden ? ' · 上级停用' : ''}
                          </span>
                        </div>
                      </div>
                    </TableCell>
                    {cells.map((value, i) => (
                      <TableCell
                        key={columns[i]}
                        className="truncate text-muted-foreground tabular-nums @max-[52rem]/list:hidden"
                      >
                        {value}
                      </TableCell>
                    ))}
                    <TableCell className="text-muted-foreground tabular-nums @max-[52rem]/list:hidden">
                      {row.sortOrder}
                    </TableCell>
                    <TableCell className="@max-[52rem]/list:hidden">
                      <Badge variant={row.enabled ? 'secondary' : 'outline'}>{row.enabled ? '已启用' : '已停用'}</Badge>
                      {hidden && <div className="text-xs text-muted-foreground">上级停用</div>}
                    </TableCell>
                    <TableCell className="pr-3 @max-[52rem]/list:w-14">
                      <div className="flex items-center justify-end gap-1">
                        <div className="flex items-center gap-1 @max-[52rem]/list:hidden">
                          {isGroup && superAdmin && (
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label={`成员权限 · ${name}`}
                              disabled={busy}
                              onClick={() => setMembers(group)}
                            >
                              <Users data-icon="inline-start" />
                              成员权限
                            </Button>
                          )}
                          {url && (
                            <ButtonLink
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`查看前台 · ${name}`}
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <ExternalLink />
                            </ButtonLink>
                          )}
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`${editable ? '编辑' : '查看'} · ${name}`}
                            onClick={info}
                            disabled={busy}
                          >
                            {editable ? <Pencil /> : <Eye />}
                          </Button>
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              aria-label={`更多 · ${name}`}
                              variant="ghost"
                              size="icon-sm"
                              className="max-sm:size-11"
                              disabled={busy}
                            >
                              <Ellipsis />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent data-ui-theme="control" align="end">
                            <DropdownMenuGroup>
                              <DropdownMenuItem onSelect={info}>
                                {editable ? <Pencil /> : <Eye />}
                                {editable ? (isGroup ? '大组设置' : `编辑${root}`) : '查看详情'}
                              </DropdownMenuItem>
                              {isGroup && superAdmin && (
                                <DropdownMenuItem onSelect={() => setMembers(group)}>
                                  <Users />
                                  成员权限
                                </DropdownMenuItem>
                              )}
                              {url && (
                                <DropdownMenuItem asChild>
                                  <a href={url} target="_blank" rel="noopener noreferrer">
                                    <ExternalLink />
                                    查看前台
                                  </a>
                                </DropdownMenuItem>
                              )}
                              {isGroup && (
                                <DropdownMenuItem asChild>
                                  <a href={destination('categories', group.id)}>
                                    <FolderOpen />
                                    查看分类
                                  </a>
                                </DropdownMenuItem>
                              )}
                              {(isCategory || isGroup) && (
                                <DropdownMenuItem asChild>
                                  <a href={destination('entries', group.id, isCategory ? row.id : undefined)}>
                                    <Link2 />
                                    查看资源
                                  </a>
                                </DropdownMenuItem>
                              )}
                              {grants.includes('toggle') && (
                                <DropdownMenuItem onSelect={() => setCheck({ row, group, remove: false })}>
                                  <Power />
                                  {row.enabled ? '停用' : '启用'}
                                </DropdownMenuItem>
                              )}
                              {removable && (
                                <DropdownMenuItem
                                  variant="destructive"
                                  onSelect={() => setCheck({ row, group, remove: true })}
                                >
                                  <Trash2 />
                                  删除{root}
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuGroup>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <AdminPagination label={`${root}分页`} page={list.page} pageSize={list.size} total={list.total} target={target} />
      {editing && (
        <Editor
          {...editing}
          kind={menu}
          categories={categories}
          categoryId={categoryId}
          canEnable={superAdmin || !!editing.group?.permissions.includes('toggle')}
          close={() => setEditing(undefined)}
        />
      )}
      {members && <Members group={members} close={() => setMembers(undefined)} />}
      {check && (
        <Confirm
          title={`${(check.remove ? '永久删除' : check.row.enabled ? '停用' : '启用') + root}？`}
          text={
            (isGroup ? '' : `${check.group.name} / `) +
            ('categoryId' in check.row ? `${category(check.row.categoryId)?.name} / ` : '') +
            label(check.row) +
            '。' +
            (check.remove
              ? isGroup
                ? '仅可删除空大组，组内授权将同步清除。'
                : '删除后不可恢复。'
              : '下级自身的启用状态保持不变，前台可见性将随之改变。')
          }
          danger={check.remove || check.row.enabled}
          accept="确认"
          close={() => setCheck(undefined)}
          run={() => void change(check)}
        />
      )}
    </div>
  )
}
