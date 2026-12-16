'use client'

import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Card } from '@9z/ui-shared/card'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@9z/ui-shared/empty'
import { FieldError } from '@9z/ui-shared/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@9z/ui-shared/input-group'
import { Pagination, PaginationContent, PaginationItem, PaginationLink } from '@9z/ui-shared/pagination'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@9z/ui-shared/table'
import { Tabs, TabsList, TabsTrigger } from '@9z/ui-shared/tabs'
import { cn } from 'cn'
import ArrowLeft from 'lucide-react/icons/arrow-left'
import CalendarDays from 'lucide-react/icons/calendar-days'
import ChevronLeft from 'lucide-react/icons/chevron-left'
import ChevronRight from 'lucide-react/icons/chevron-right'
import FileText from 'lucide-react/icons/file-text'
import Folder from 'lucide-react/icons/folder'
import Globe from 'lucide-react/icons/globe'
import MessageSquareText from 'lucide-react/icons/message-square-text'
import PanelsTopLeft from 'lucide-react/icons/panels-top-left'
import PenLine from 'lucide-react/icons/pen-line'
import Plus from 'lucide-react/icons/plus'
import Reply from 'lucide-react/icons/reply'
import RotateCcw from 'lucide-react/icons/rotate-ccw'
import Search from 'lucide-react/icons/search'
import SquarePen from 'lucide-react/icons/square-pen'
import UserRound from 'lucide-react/icons/user-round'
import X from 'lucide-react/icons/x'
import { useState, type FormEvent, type ReactNode } from 'react'
import { id, search } from '../protocol/inputs.js'
import { destination, resources, blogPath, type Resource } from '../protocol/routes.js'
import type { ManagementData } from '../protocol/views.js'
import { ArchiveFilter } from './archive-filter.js'
import { BlogSelect, categoryOptions, commentOrders, positions } from './blog-select.js'
import { Editor } from './editor.js'
import {
  ActionFeedback,
  dateOf,
  moderation,
  publication,
  RecordActions,
  rowTitle,
  Status,
  Tags,
  useManagement,
  type Management,
  type Row,
} from './management-actions.js'
import './blog.css'

const captions = {
  posts: '文章列表',
  pages: '单页列表',
  categories: '文章分类',
  comments: '评论审核',
  'friend-links': '友链列表',
}
const createLabels = { posts: '写文章', pages: '新建单页', categories: '新建分类', 'friend-links': '添加友链' }
const icons = {
  posts: FileText,
  pages: PanelsTopLeft,
  categories: Folder,
  comments: MessageSquareText,
  'friend-links': Globe,
}

function Filters({ content, target }: { content: ManagementData; target: string }) {
  const [path, query] = target.split('?')
  const params = new URLSearchParams(query)
  const { resource } = content
  const comments = resource === 'comments'
  const initial = params.get(comments ? 'postId' : 'q') ?? ''
  const [term, setTerm] = useState(initial)
  const [error, fail] = useState('')
  if (resource === 'categories' || resource === 'friend-links') return null
  const status = params.get('status') ?? 'all'
  function filter(changes: Record<string, string | undefined>) {
    window.location.assign(destination(target, { cursor: undefined, id: undefined, ...changes }))
  }
  function find(event?: FormEvent) {
    event?.preventDefault()
    const value = event ? term.trim() : ''
    if (comments) {
      if (value && !id.safeParse(value).success) return fail('请填写有效的文章 ID。')
      filter({ postId: value })
    } else {
      if (value && !search.shape.query.safeParse(value).success) return fail('请输入 2 至 100 个字符。')
      window.location.assign(
        destination(path, { mode: value ? 'search' : undefined, q: value, status: params.get('status') ?? undefined }),
      )
    }
  }
  if (content.resource === 'posts' && params.get('mode') === 'archive') {
    const selection = Object.fromEntries(Array.from(params, ([key, value]) => [key, Number(value)]))
    return (
      <>
        <div className="flex items-center gap-2 text-sm font-medium">
          <CalendarDays className="size-4" />
          按发布时间查找
          <ButtonLink className="ml-auto" size="sm" href={path}>
            <ArrowLeft />
            返回列表
          </ButtonLink>
        </div>
        <Card className="flex-row flex-wrap items-center gap-2 p-3 shadow-none">
          <ArchiveFilter path={path} selection={selection} admin />
          <div className="ml-auto flex flex-wrap gap-1">
            {content.months.map(({ year, month, count }) => (
              <ButtonLink
                key={`${year}-${month}`}
                size="sm"
                variant={year === selection.year && month === selection.month ? 'default' : 'ghost'}
                href={destination(path, { mode: 'archive', year: String(year), month: String(month) })}
              >
                {year} 年 {month} 月 <span className="text-xs opacity-70">{count}</span>
              </ButtonLink>
            ))}
          </div>
        </Card>
      </>
    )
  }
  const small = { size: 'sm', className: 'min-w-0 max-w-full max-sm:min-h-10' } as const
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <Tabs
        activationMode="manual"
        value={status}
        onValueChange={value => filter({ status: value === 'all' ? undefined : value })}
      >
        <TabsList variant="line" className="pl-0 max-sm:h-10!" aria-label="筛选状态">
          {Object.entries({ all: '全部', ...(comments ? moderation : publication) }).map(([key, label]) => (
            <TabsTrigger value={key} key={key} className="px-2.5 max-sm:px-2! max-sm:text-xs!">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full!">
        {(comments || resource === 'posts') && (
          <form onSubmit={find} className="flex min-w-0 flex-col gap-1 max-sm:w-full!">
            <InputGroup className="h-8 w-56 max-w-full max-sm:h-10! max-sm:w-full!">
              <InputGroupInput
                value={term}
                type="search"
                className="h-8 max-sm:h-10! [&::-webkit-search-cancel-button]:hidden"
                aria-label={comments ? '文章 ID' : '搜索文章'}
                placeholder={comments ? '按文章 ID 筛选' : '搜索标题、摘要或正文'}
                aria-invalid={!!error}
                onChange={event => {
                  setTerm(event.target.value)
                  fail('')
                }}
              />
              <InputGroupAddon>
                <InputGroupButton type="submit" size="icon-xs" aria-label="查询">
                  <Search />
                </InputGroupButton>
              </InputGroupAddon>
              {term && (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    type="button"
                    size="icon-xs"
                    aria-label="清空"
                    onClick={() => {
                      setTerm('')
                      fail('')
                      if (initial) find()
                    }}
                  >
                    <X />
                  </InputGroupButton>
                </InputGroupAddon>
              )}
            </InputGroup>
            {error && <FieldError>{error}</FieldError>}
          </form>
        )}
        {content.resource === 'posts' && (
          <>
            {!term && !initial && (
              <BlogSelect
                {...small}
                label="文章分类"
                value={params.get('categoryId') ?? ''}
                emptyLabel="全部分类"
                options={categoryOptions(content.choices)}
                onValueChange={categoryId => filter({ categoryId })}
              />
            )}
            <ButtonLink size="sm" variant="outline" className="max-sm:min-h-10" href={`${path}?mode=archive`}>
              <CalendarDays />
              发布时间
            </ButtonLink>
          </>
        )}
        {resource === 'pages' && (
          <BlogSelect
            {...small}
            label="展示位置"
            value={params.get('position') ?? ''}
            options={positions}
            emptyLabel="全部位置"
            onValueChange={position => filter({ position })}
          />
        )}
        {comments && (
          <BlogSelect
            {...small}
            label="评论排序"
            value={params.get('order') ?? 'desc'}
            options={commentOrders}
            onValueChange={order => filter({ order })}
          />
        )}
        {query && (
          <ButtonLink href={path} size="icon-sm" variant="ghost" aria-label="清除筛选">
            <RotateCcw />
          </ButtonLink>
        )}
      </div>
    </div>
  )
}

function description(row: Row) {
  if ('postId' in row) return [`用户 ${row.userId.slice(0, 6)}`, row.ipLocation].filter(Boolean).join(' · ')
  if ('name' in row) return 'slug' in row ? row.slug : row.url
  return 'position' in row ? blogPath(`pages/${row.slug}`) : row.summary || row.slug
}

function MainCell({ row, resource, href, meta }: { row: Row; resource: Resource; href: string; meta: ReactNode }) {
  const name = rowTitle(row)
  const sub = description(row)
  const Icon = resource === 'comments' ? UserRound : icons[resource]
  return (
    <div className="flex min-w-0 items-center gap-3">
      {resource !== 'posts' && (
        <span
          aria-hidden
          className={cn(
            'hidden shrink-0 items-center justify-center bg-muted text-foreground/70 @min-[46rem]/blog:inline-flex!',
            resource === 'friend-links' ? 'size-10' : 'size-8',
            resource === 'comments' || resource === 'friend-links' ? 'rounded-full' : 'rounded-lg',
          )}
        >
          <Icon className="size-4" />
        </span>
      )}
      <div className="flex min-w-0 flex-col items-start gap-0.5">
        <div className="mb-1 flex w-full flex-wrap items-center gap-2 text-xs @min-[46rem]/blog:hidden!">
          <Status row={row} plain />
          {meta}
        </div>
        <ButtonLink
          href={href}
          title={name}
          variant="link"
          className={cn(
            'h-auto min-h-0 max-w-full justify-start p-0 text-left leading-6 whitespace-normal text-foreground hover:no-underline',
            resource === 'comments' && 'font-normal',
          )}
        >
          <span className={cn('wrap-anywhere', resource === 'comments' ? 'line-clamp-2' : 'line-clamp-1')}>{name}</span>
        </ButtonLink>
        <span title={sub} className="max-w-full truncate text-xs">
          {sub}
        </span>
        {'description' in row && row.description && (
          <span className="line-clamp-2 text-xs @min-[46rem]/blog:hidden!">{row.description}</span>
        )}
      </div>
    </div>
  )
}

type Column = [string, string]
const columns: Record<Resource, Column[]> = {
  posts: [
    ['文章', ''],
    ['状态', 'w-24'],
    ['分类', 'w-28'],
    ['标签', 'w-[18%] @max-[58rem]/blog:hidden!'],
    ['更新日期', 'w-28'],
  ],
  pages: [
    ['单页', ''],
    ['状态', 'w-24'],
    ['展示位置', 'w-32'],
    ['排序', 'w-24'],
    ['更新日期', 'w-28'],
  ],
  categories: [
    ['分类', 'w-[29%]'],
    ['说明', ''],
    ['排序', 'w-24'],
  ],
  comments: [
    ['评论内容', ''],
    ['所属文章', 'w-32 @max-[59rem]/blog:hidden!'],
    ['状态', 'w-24'],
    ['站长回复', 'w-24'],
    ['提交时间', 'w-40'],
  ],
  'friend-links': [
    ['站点', 'w-[32%]'],
    ['说明', ''],
    ['状态', 'w-28'],
    ['排序', 'w-24'],
  ],
}

function rowData(row: Row, choices: Record<string, string>): { meta: ReactNode; cells: ReactNode[] } {
  const status = <Status row={row} />
  if ('postId' in row) {
    const date = dateOf(row.createdAt, true)
    return {
      meta: date,
      cells: [
        <span key="post" className="font-mono text-xs" title={row.postId}>
          {row.postId.slice(0, 8)}
        </span>,
        status,
        row.replyContent ? (
          <span key="reply" className="inline-flex items-center gap-1 text-xs">
            <Reply className="size-3.5" />
            已回复
          </span>
        ) : (
          '—'
        ),
        date,
      ],
    }
  }
  if ('name' in row)
    return {
      meta: `排序 ${row.sortOrder}`,
      cells: [row.description || '—', ...('enabled' in row ? [status] : []), row.sortOrder],
    }
  const date = dateOf(row.updatedAt)
  if ('position' in row)
    return {
      meta: `${positions[row.position ?? 'null']} · 排序 ${row.sortOrder}`,
      cells: [status, positions[row.position ?? 'null'], row.sortOrder, date],
    }
  const category = choices[row.categoryId] ?? row.categoryId
  return {
    meta: (
      <span className="min-w-0 truncate">
        {category} · {date}
      </span>
    ),
    cells: [
      status,
      <span key="name" className="block truncate" title={category}>
        {category}
      </span>,
      row.tags.length ? <Tags key="tags" tags={row.tags} /> : '—',
      date,
    ],
  }
}

function Records({ content, manager }: { content: ManagementData; manager: Management }) {
  const { resource, items } = content
  const cols = columns[resource]
  const choices = resource === 'posts' ? categoryOptions(content.choices) : {}
  const Icon = resource === 'comments' ? MessageSquareText : SquarePen
  return (
    <Card className="gap-0 overflow-hidden py-0 shadow-none">
      <Table className="table-fixed border-collapse">
        <TableHeader className="@max-[46rem]/blog:hidden!">
          <TableRow className="bg-muted/50 hover:bg-muted/50">
            {cols.map(([title, width], index) => (
              <TableHead key={title} className={cn('px-3 text-xs text-muted-foreground', width, !index && 'pl-5')}>
                {title}
              </TableHead>
            ))}
            <TableHead className="w-24 pr-4 text-center text-xs text-muted-foreground">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map(row => {
            const href = destination(manager.target, { id: row.id })
            const { meta, cells } = rowData(row, choices)
            const label = `${resource === 'comments' ? '审核' : '编辑'} · ${rowTitle(row).slice(0, 25)}`
            return (
              <TableRow key={row.id} className="hover:bg-transparent has-aria-expanded:bg-transparent">
                <TableCell className="p-3 pl-4 whitespace-normal text-muted-foreground @min-[46rem]/blog:pl-5!">
                  <MainCell row={row} href={href} resource={resource} meta={meta} />
                </TableCell>
                {cols.slice(1).map(([title, width], index) => (
                  <TableCell
                    key={title}
                    className={cn(
                      width,
                      'p-3 text-[13px] whitespace-normal text-muted-foreground tabular-nums @max-[46rem]/blog:hidden!',
                    )}
                  >
                    <div className="min-w-0 wrap-anywhere">{cells[index]}</div>
                  </TableCell>
                ))}
                <TableCell className="w-14 pr-3! @min-[46rem]/blog:w-24! @min-[46rem]/blog:pr-4!">
                  <div className="flex items-center justify-end gap-1">
                    <ButtonLink
                      href={href}
                      aria-label={label}
                      title={label}
                      size="icon-sm"
                      variant="ghost"
                      className="text-muted-foreground @max-[46rem]/blog:hidden!"
                    >
                      <Icon />
                    </ButtonLink>
                    <RecordActions manager={manager} row={row} />
                  </div>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </Card>
  )
}

export function ManagementList({
  content,
  target,
  categoryPath,
}: {
  content: ManagementData
  target: string
  categoryPath: string
}) {
  const { resource, items, item, nextCursor } = content
  const [creating, create] = useState(false)
  const editing = !!item || creating
  const manager = useManagement(resource, target, editing)
  const first = destination(target, { cursor: undefined, id: undefined })
  const path = target.split('?')[0]
  const list = destination(target, { id: undefined })
  const hasPrevious = list !== first
  const filtered = first !== path
  const Icon = icons[resource]
  const add = resource !== 'comments' && (
    <Button size="sm" className="max-sm:min-h-10" onClick={() => create(true)}>
      {resource === 'posts' ? <PenLine /> : <Plus />}
      {createLabels[resource]}
    </Button>
  )
  function close() {
    if (item) window.location.assign(list)
    else {
      create(false)
      manager.fail('')
      manager.tagFail('')
    }
  }
  return (
    <div data-blog-editor="" className="@container/blog flex min-w-0 flex-1 flex-col">
      {(!editing || !(resource === 'posts' || resource === 'pages')) && (
        <section className="flex min-w-0 flex-col gap-4 pb-5 @min-[40rem]/blog:pt-2">
          <div className="flex min-h-9 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <h2 className="m-0 text-xl leading-8 font-semibold tracking-tight">{captions[resource]}</h2>
              <Badge variant="secondary" className="tabular-nums" title="本批记录数">
                {items.length}
              </Badge>
            </div>
            {(items.length > 0 || filtered) && add}
          </div>
          <Filters content={content} target={list} />
          {!editing && manager.error && <FieldError>{manager.error}</FieldError>}
          {items.length ? (
            <Records content={content} manager={manager} />
          ) : (
            <Empty className="min-h-72 rounded-xl border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Icon />
                </EmptyMedia>
                <EmptyTitle>
                  {filtered ? '没有匹配的' : '暂无'}
                  {resources[resource]}
                </EmptyTitle>
              </EmptyHeader>
              {filtered ? (
                <ButtonLink href={path} variant="outline" size="sm">
                  清除筛选
                </ButtonLink>
              ) : (
                add
              )}
            </Empty>
          )}
          {(hasPrevious || nextCursor) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">本批 {items.length} 条</span>
              <Pagination className="mx-0 w-auto">
                <PaginationContent>
                  {hasPrevious && (
                    <PaginationItem>
                      <PaginationLink size="sm" href={first}>
                        <ChevronLeft />
                        返回首批
                      </PaginationLink>
                    </PaginationItem>
                  )}
                  {nextCursor && (
                    <PaginationItem>
                      <PaginationLink size="sm" href={destination(first, { cursor: nextCursor })}>
                        下一批
                        <ChevronRight />
                      </PaginationLink>
                    </PaginationItem>
                  )}
                </PaginationContent>
              </Pagination>
            </div>
          )}
        </section>
      )}
      {editing && <Editor content={content} categoryPath={categoryPath} close={close} manager={manager} />}
      {!editing && <ActionFeedback manager={manager} />}
    </div>
  )
}
