'use client'

import type { PageInput } from '../protocol/views.js'

import {
  adminPageSize,
  type AdminSummary,
  type AdminList,
  type AdminDetail,
  type AdminRow,
} from '../protocol/contracts.js'
import { request, errorText } from './client.js'
import { Alert, AlertTitle } from '@9z/ui-shared/alert'
import { Avatar, AvatarFallback } from '@9z/ui-shared/avatar'
import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupButton } from '@9z/ui-shared/input-group'
import { Separator } from '@9z/ui-shared/separator'
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@9z/ui-shared/table'
import { Tabs, TabsList, TabsTrigger } from '@9z/ui-shared/tabs'
import { Spinner } from '@9z/ui-shared/spinner'
import { useState, useRef, useEffect, Fragment } from 'react'
import Search from 'lucide-react/icons/search'
import Trash2 from 'lucide-react/icons/trash-2'
import ArrowDown from 'lucide-react/icons/arrow-down'
import ArrowUp from 'lucide-react/icons/arrow-up'
import Eye from 'lucide-react/icons/eye'
import ChevronRight from 'lucide-react/icons/chevron-right'
import X from 'lucide-react/icons/x'
import Check from 'lucide-react/icons/check'
import CalendarDays from 'lucide-react/icons/calendar-days'
import FileSearch from 'lucide-react/icons/file-search'
import { AdminPagination } from '@9z/admin-server/pagination'
import {
  themes,
  keyName,
  labelOf,
  dateText,
  time,
  jobText,
  descriptionOf,
  filled,
  contactOf,
  fromDocument,
} from './presentation.js'
import { Choice, Panel, Confirm, Action, Status, useInteractive } from './controls.js'
function Person({ user }: { user: AdminSummary }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Avatar className="hidden size-8 sm:flex">
        <AvatarFallback className="bg-muted text-xs font-medium">{user.name[0] || '—'}</AvatarFallback>
      </Avatar>
      <div className="min-w-0">
        <div className="truncate font-medium" title={user.name}>
          {user.name}
        </div>
        <div className="truncate text-xs text-muted-foreground">{user.account || '账号已不存在'}</div>
      </div>
    </div>
  )
}
function ResumeDetails({ detail }: { detail: AdminDetail }) {
  const { resume: user, share: record } = detail
  const doc = fromDocument(detail.document)
  const meta = record
    ? [
        ['分享备注', record.note],
        ['分享主题', themes[record.theme]],
        ['简历版本', `第 ${record.revision} 版`],
        ['创建时间', time(record.createdAt)],
        ['到期时间', time(record.expiresAt)],
        ['撤销时间', record.revokedAt ? time(record.revokedAt) : '—'],
      ]
    : [
        ['当前版本', `第 ${user.revision} 版`],
        ['创建时间', time(user.createdAt)],
        ['更新时间', time(user.updatedAt)],
      ]
  return (
    <>
      <div className="flex items-center justify-between">
        <Person user={user} />
        {record && <Status record={record} />}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 rounded-lg bg-muted/60 p-4 text-sm">
        {meta.map(([label, value]) => (
          <Fragment key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words tabular-nums">{value}</dd>
          </Fragment>
        ))}
      </dl>
      <div className="grid gap-2">
        <h3 className="text-xl font-semibold">{doc.basic.name}</h3>
        <p>{doc.basic.title}</p>
        <p className="text-xs text-muted-foreground">{contactOf(doc, !record)}</p>
      </div>
      {doc.display.order
        .filter(k => filled(doc, k) && (!record || !doc.display.hidden.includes(k)))
        .map(k => (
          <div key={k} className="grid gap-3">
            <Separator />
            <h4 className="font-semibold">{keyName(k)}</h4>
            {k === 'inline' ? (
              <p className="leading-6">{doc.inline}</p>
            ) : k === 'job' ? (
              jobText(doc.job)
            ) : (
              doc[k].map(row => (
                <div key={row.id}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <b className="font-medium">{labelOf(row)}</b>
                    <small className="text-muted-foreground">{dateText(row)}</small>
                  </div>
                  <p className="mt-1 whitespace-pre-line text-muted-foreground">{descriptionOf(row)}</p>
                </div>
              ))
            )}
          </div>
        ))}
    </>
  )
}

export function Management({
  input,
}: {
  input: Omit<Extract<PageInput, { page: 'manage' }>, 'shell'> & { sharesPath: string }
}) {
  const interactive = useInteractive()
  const sharing = input.menu === 'shares'
  const [data, setData] = useState<(AdminList & { filtered: boolean }) | null>(() => ({
    ...input.list,
    filtered: !!input.resumeId,
  }))
  const [filter, setFilter] = useState('全部')
  const [themeFilter, setThemeFilter] = useState('all')
  const [newFirst, setNewFirst] = useState(true)
  const [search, setSearch] = useState('')
  const [focus, setFocus] = useState(input.resumeId)
  const [current, setCurrent] = useState(1)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [reading, setReading] = useState(false)
  const [detail, setDetail] = useState<AdminDetail | null>(null)
  const [person, select] = useState<AdminSummary | null>(null)
  const [refresh, reload] = useState(0)
  const lookup = useRef<AbortController | null>(null)
  const deleting = useRef<AbortController | null>(null)
  const close = () => {
    lookup.current?.abort()
    setDetail(null)
    setReading(false)
    select(null)
  }
  useEffect(
    () => () => {
      lookup.current?.abort()
      deleting.current?.abort()
    },
    [],
  )
  const reset = () => {
    if (focus) {
      window.location.assign(input.sharesPath)
      return
    }
    setFocus(undefined)
    setFilter('全部')
    setSearch('')
    setThemeFilter('all')
    setCurrent(1)
  }
  const rows = data?.items ?? []
  const keywords = search.trim()
  const filtered = !!(focus || keywords || themeFilter !== 'all' || filter !== '全部')
  const requestBody = JSON.stringify({
    page: current,
    keyword: keywords || undefined,
    order: newFirst ? 'desc' : 'asc',
    ...(sharing
      ? {
          resumeId: focus,
          theme: themeFilter === 'all' ? undefined : themeFilter,
          status:
            filter === '有效'
              ? 'active'
              : filter === '已撤销'
                ? 'revoked'
                : filter === '已过期'
                  ? 'expired'
                  : undefined,
        }
      : { hasShares: filter === '全部' ? undefined : filter === '有分享' }),
  })
  const initial = useRef(requestBody)
  const listPath = sharing ? 'manage/shares/list' : 'manage/list'
  useEffect(() => {
    if (!refresh && initial.current === requestBody) return
    initial.current = ''
    const controller = new AbortController()
    setPending(true)
    setError('')
    const timer = setTimeout(
      async () => {
        try {
          const result = await request<AdminList>(listPath, JSON.parse(requestBody), controller.signal)
          if (controller.signal.aborted) return
          if (!result.items.length && result.page > 1) {
            setCurrent(Math.max(1, Math.ceil(result.total / adminPageSize)))
            return
          }
          setData({ ...result, filtered })
        } catch (error) {
          if (!controller.signal.aborted) {
            setData(null)
            setError(errorText(error))
          }
        } finally {
          if (!controller.signal.aborted) setPending(false)
        }
      },
      keywords ? 200 : 0,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [requestBody, refresh, keywords, listPath, filtered])
  async function open(row: AdminRow) {
    lookup.current?.abort()
    const controller = new AbortController()
    lookup.current = controller
    setError('')
    setReading(true)
    try {
      const result = await request<AdminDetail>(
        sharing ? 'manage/shares/read' : 'manage/read',
        { id: row.share?.id ?? row.resume.id },
        controller.signal,
      )
      if (!controller.signal.aborted) setDetail(result)
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(errorText(error))
        setReading(false)
      }
    }
  }
  async function erase() {
    if (!person || deleting.current) return
    const controller = new AbortController()
    deleting.current = controller
    setError('')
    setNotice('')
    select(null)
    setPending(true)
    try {
      await request('manage/delete', { id: person.id, expectedRevision: person.revision }, controller.signal)
      if (!controller.signal.aborted) setNotice(`已删除${person.name}的简历及关联分享。`)
    } catch (reason) {
      if (!controller.signal.aborted) {
        setData(null)
        setError(errorText(reason))
        setPending(false)
      }
      return
    } finally {
      deleting.current = null
    }
    reload(v => v + 1)
  }
  const title = sharing ? '分享记录' : '简历列表'
  const category = sharing ? ['全部', '有效', '已过期', '已撤销'] : ['全部', '有分享', '无分享']
  return (
    <>
      <section inert={!interactive} className="mx-auto flex w-full max-w-[1420px] flex-col gap-4 pb-8 md:px-3 xl:px-7">
        <div className="mt-1 mb-2 flex items-end justify-between gap-2">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2.5">
              <h2 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
                <span>{title}</span>
                {data && (
                  <Badge variant="secondary" className="tabular-nums">
                    {data.filtered ? `匹配 ${data.total} 条` : data.total}
                  </Badge>
                )}
              </h2>
              {data?.filtered && (
                <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={reset}>
                  <X />
                  清除筛选
                </Button>
              )}
              {pending && <Spinner className="text-muted-foreground transition-opacity delay-150 starting:opacity-0" />}
            </div>
            <p className="text-sm text-muted-foreground">
              {sharing ? '所有用户的分享记录，包含已过期和已撤销的链接。' : '所有用户已保存的简历，每个账号一份。'}
            </p>
          </div>
          <p className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
            <CalendarDays className="size-3.5" />
            北京时间
          </p>
        </div>
        {error && (
          <Alert variant="destructive">
            <AlertTitle>{error}</AlertTitle>
            <Button size="sm" variant="outline" onClick={() => reload(v => v + 1)}>
              刷新
            </Button>
          </Alert>
        )}
        {notice && (
          <Alert role="status">
            <Check />
            <AlertTitle>{notice}</AlertTitle>
            <Button
              className="absolute top-2 right-2"
              variant="ghost"
              size="icon-sm"
              aria-label="关闭提示"
              onClick={() => setNotice('')}
            >
              <X />
            </Button>
          </Alert>
        )}
        <div className="flex flex-wrap items-center gap-2.5">
          <Tabs
            value={filter}
            onValueChange={v => {
              setFilter(v)
              setCurrent(1)
            }}
          >
            <TabsList aria-label="筛选分享状态">
              {category.map(name => (
                <TabsTrigger key={name} value={name} className="px-3">
                  {name}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="ml-auto flex w-full items-center gap-2 md:w-auto">
            <InputGroup className="min-w-0 flex-1 md:w-64 lg:w-72">
              <InputGroupInput
                aria-label="搜索"
                maxLength={160}
                placeholder={sharing ? '搜索姓名、账号或分享备注' : '搜索姓名、账号、职位或城市'}
                value={search}
                onChange={e => {
                  setSearch(e.target.value)
                  setCurrent(1)
                }}
              />
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              {search && (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    size="icon-xs"
                    aria-label="清空搜索"
                    onClick={() => {
                      setSearch('')
                      setCurrent(1)
                    }}
                  >
                    <X />
                  </InputGroupButton>
                </InputGroupAddon>
              )}
            </InputGroup>
            {sharing && (
              <Choice
                label="分享主题"
                className="w-28"
                items={[['all', '全部主题'], ...Object.entries(themes)]}
                value={themeFilter}
                onChange={v => {
                  setThemeFilter(v)
                  setCurrent(1)
                }}
              />
            )}
          </div>
        </div>
        {focus && data && (
          <Badge variant="outline" className="max-w-full">
            {rows[0]?.resume.account || '指定简历'}
          </Badge>
        )}
        <div inert={pending} aria-busy={pending} className="overflow-hidden rounded-lg border">
          <Table
            aria-label={title}
            className="table-fixed [&_td]:py-3 [&_td:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:first-child]:pl-4 [&_th:last-child]:pr-4"
          >
            <TableHeader className="bg-muted/60">
              <TableRow>
                <TableHead>{sharing ? '分享人' : '所属账号'}</TableHead>
                <TableHead className="hidden whitespace-normal sm:table-cell">
                  {sharing ? '分享备注' : '简历姓名 / 职业标题'}
                </TableHead>
                <TableHead className="hidden w-20 lg:table-cell 2xl:w-28">{sharing ? '主题' : '城市'}</TableHead>
                <TableHead className="hidden w-22 xl:table-cell 2xl:w-28">{sharing ? '分享版本' : '版本'}</TableHead>
                {!sharing && <TableHead className="hidden w-22 md:table-cell 2xl:w-32">分享次数</TableHead>}
                <TableHead
                  className="hidden w-40 lg:table-cell 2xl:w-48"
                  aria-sort={newFirst ? 'descending' : 'ascending'}
                >
                  <Button
                    className="-ml-2"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setNewFirst(!newFirst)
                      setCurrent(1)
                    }}
                  >
                    {sharing ? '创建时间' : '更新时间'}
                    {newFirst ? <ArrowDown /> : <ArrowUp />}
                  </Button>
                </TableHead>
                {sharing && (
                  <>
                    <TableHead className="hidden w-40 xl:table-cell 2xl:w-48">到期时间</TableHead>
                    <TableHead className="w-22 2xl:w-28">状态</TableHead>
                  </>
                )}
                <TableHead className={sharing ? 'w-20 text-right md:w-26' : 'w-28 text-right md:w-36'}>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(row => {
                const { resume: user, share } = row,
                  basic = user
                return (
                  <TableRow key={share?.id ?? user.id}>
                    <TableCell>
                      <Person user={user} />
                      <div className="mt-1 truncate text-xs sm:hidden">
                        {sharing ? share?.note || '未填写备注' : basic.title}
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <div className="truncate font-medium">{sharing ? share?.note || '未填写备注' : basic.name}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {share ? (
                          <span className="xl:hidden">
                            <span className="lg:hidden">{themes[share.theme]} · </span>第{' '}
                            {share?.revision ?? user.revision} 版
                          </span>
                        ) : (
                          basic.title
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden truncate lg:table-cell" title={share ? undefined : basic.city}>
                      {share ? themes[share.theme] : basic.city}
                    </TableCell>
                    <TableCell className="hidden truncate text-muted-foreground tabular-nums xl:table-cell">
                      第 {share?.revision ?? user.revision} 版
                    </TableCell>
                    {!sharing && (
                      <TableCell className="hidden md:table-cell">
                        {user.shares > 0 ? (
                          <Button
                            variant="link"
                            className="-ml-2"
                            size="sm"
                            aria-label={`查看${user.name}的分享`}
                            asChild
                          >
                            <a href={`${input.sharesPath}?resumeId=${user.id}`}>
                              {user.shares} 次<ChevronRight className="size-3" />
                            </a>
                          </Button>
                        ) : (
                          <span className="text-muted-foreground">0 次</span>
                        )}
                      </TableCell>
                    )}
                    <TableCell className="hidden text-muted-foreground tabular-nums lg:table-cell">
                      {time(share?.createdAt ?? user.updatedAt)}
                    </TableCell>
                    {share && (
                      <>
                        <TableCell className="hidden text-muted-foreground tabular-nums xl:table-cell">
                          {time(share.expiresAt)}
                        </TableCell>
                        <TableCell>
                          <Status record={share} />
                        </TableCell>
                      </>
                    )}
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="max-sm:px-1.5"
                          aria-label={
                            sharing ? `查看${share?.note || '未填写备注'}的分享详情` : `查看${user.name}的简历`
                          }
                          onClick={() => open(row)}
                        >
                          <Eye className="hidden size-3.5 md:block" />
                          {sharing ? '详情' : '查看'}
                        </Button>
                        {!sharing && (
                          <Action
                            title={`删除${user.name}的简历`}
                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => select(user)}
                          >
                            <Trash2 />
                          </Action>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          {data && !rows.length && (
            <div className="flex flex-col items-center gap-3 py-20 text-sm text-muted-foreground">
              <FileSearch className="size-7" />
              {data.filtered ? '没有匹配的记录' : sharing ? '暂无分享记录' : '暂无简历'}
              {data.filtered && (
                <Button variant="outline" size="sm" onClick={reset}>
                  重置筛选
                </Button>
              )}
            </div>
          )}
        </div>
        {data && (
          <AdminPagination
            label={`${title}分页`}
            page={data.page}
            total={data.total}
            pageSize={adminPageSize}
            onPageChange={setCurrent}
          />
        )}
      </section>
      {reading && (
        <Panel
          title={sharing ? '分享详情' : '查看简历'}
          close={close}
          description={
            sharing ? '以下是分享时的公开内容。时间均为北京时间。' : '当前保存的简历，仅供查阅。时间均为北京时间。'
          }
        >
          {detail ? <ResumeDetails detail={detail} /> : <Spinner />}
        </Panel>
      )}
      {person && (
        <Confirm title={`删除${person.name}的简历？`} action="永久删除" close={close} confirm={erase}>
          账号 {person.account} 的简历、快照及 {person.shares} 条分享记录会被永久删除。原链接将无法访问或下载
          PDF，已下载的文件无法撤回。
        </Confirm>
      )}
    </>
  )
}
