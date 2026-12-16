'use client'

import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@9z/ui-shared/alert-dialog'
import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@9z/ui-shared/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@9z/ui-shared/dropdown-menu'
import { Separator } from '@9z/ui-shared/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@9z/ui-shared/tooltip'
import { cn } from 'cn'
import Archive from 'lucide-react/icons/archive'
import ArrowRight from 'lucide-react/icons/arrow-right'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import Check from 'lucide-react/icons/check'
import CircleAlert from 'lucide-react/icons/circle-alert'
import CircleCheck from 'lucide-react/icons/circle-check'
import Copy from 'lucide-react/icons/copy'
import Ellipsis from 'lucide-react/icons/ellipsis'
import Eye from 'lucide-react/icons/eye'
import FileText from 'lucide-react/icons/file-text'
import Link2 from 'lucide-react/icons/link-2'
import Reply from 'lucide-react/icons/reply'
import Send from 'lucide-react/icons/send'
import SquarePen from 'lucide-react/icons/square-pen'
import Trash2 from 'lucide-react/icons/trash-2'
import Unlink from 'lucide-react/icons/unlink'
import X from 'lucide-react/icons/x'
import type { LucideIcon } from 'lucide-react/types'
import { useState, useEffect, useRef, type ComponentProps } from 'react'
import type { PostContentAuditReport } from '../models/post-content-audit.js'
import { blogApi, blogPath, destination, managePath, type ManagementTarget, type Resource } from '../protocol/routes.js'
import type { ManagedComment, ManagementData } from '../protocol/views.js'

const deletion = {
  posts: '标签关联、评论、点赞和阅读标记将一起删除。',
  pages: '该页面将从所有展示位置移除。',
  categories: '有关联文章时无法删除，请先迁移这些文章。',
  'friend-links': '将永久移除此友链。',
  comments: '评论和站长回复将一起删除。',
}
const messages: Record<number, string> = {
  400: '请核对输入字段及长度。',
  401: '登录已过期，请重新登录。',
  403: '当前账号无权执行此操作。',
  404: '目标或关联记录已不存在，请核对后重试。',
  409: '名称、地址重复或关联状态冲突，请核对后重试。',
  413: '提交内容超过传输限制。',
}
const severity = { block: '阻止发布', warning: '建议', info: '提示' }

function encode(values: object): RequestInit {
  if ('content' in values && typeof values.content === 'string') {
    const { content, ...fields } = values
    const body = new FormData()
    body.set('fields', JSON.stringify(fields))
    body.set('content', new Blob([content], { type: 'text/markdown' }), 'content.md')
    return { body }
  }
  return { headers: { 'content-type': 'application/json' }, body: JSON.stringify(values) }
}

export type Row = ManagementData['items'][number]
export const rowTitle = (row: Row) => ('title' in row ? row.title : 'name' in row ? row.name : row.content)
export const dateOf = (date: Date, time = false) =>
  date
    .toISOString()
    .slice(0, time ? 16 : 10)
    .replace('T', ' ')
export const publication = { draft: '草稿', published: '已发布', archived: '已归档' }
export const moderation = { pending: '待审核', approved: '已通过', rejected: '已拒绝' }
const states = { ...publication, ...moderation, enabled: '已启用', disabled: '已停用' }

export function CommentPostLink({ post }: { post: ManagedComment['post'] }) {
  return (
    <ButtonLink
      variant="link"
      size="xs"
      href={post.href}
      title={post.title}
      target="_blank"
      rel="noopener noreferrer"
      className="h-auto max-w-full justify-start gap-1 text-left leading-5 whitespace-normal has-[>svg]:px-0"
    >
      <FileText className="size-3.5" />
      <span className="line-clamp-2 min-w-0 wrap-anywhere">{post.title}</span>
      <ArrowUpRight className="size-3.5" />
    </ButtonLink>
  )
}

export function Status({ row, plain = false }: { row: Row; plain?: boolean }) {
  const value = 'status' in row ? row.status : 'enabled' in row ? (row.enabled ? 'enabled' : 'disabled') : null
  if (!value) return null
  const dot = (
    <span
      aria-hidden
      className={cn(
        'size-1.5 shrink-0 rounded-full',
        ['published', 'approved', 'enabled'].includes(value)
          ? 'bg-emerald-600'
          : value === 'pending'
            ? 'bg-site-current'
            : 'bg-muted-foreground/65',
      )}
    />
  )
  return plain ? (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      {dot}
      {states[value]}
    </span>
  ) : (
    <Badge variant="outline" className="gap-1.5 font-normal">
      {dot}
      {states[value]}
    </Badge>
  )
}
export function Tags({ tags, limit = 2 }: { tags: { id: string; name: string }[]; limit?: number }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5" title={tags.map(t => t.name).join('、')}>
      {tags.slice(0, limit).map(t => (
        <Badge key={t.id} variant="secondary" className="max-w-full rounded-md px-1.5 font-normal text-foreground/80">
          <span className="max-w-28 truncate">{t.name}</span>
        </Badge>
      ))}
      {tags.length > limit && <span className="text-xs text-muted-foreground">+{tags.length - limit}</span>}
    </span>
  )
}
export function IconButton({
  label,
  icon: Icon,
  className,
  ...props
}: ComponentProps<typeof Button> & { label: string; icon: LucideIcon }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className={cn('text-muted-foreground hover:text-foreground max-sm:size-10', className)}
          aria-label={label}
          {...props}
        >
          <Icon aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent data-ui-theme="control">{label}</TooltipContent>
    </Tooltip>
  )
}

type Action =
  | 'create'
  | 'update'
  | 'audit'
  | 'publish'
  | 'archive'
  | 'reply'
  | 'approve'
  | 'reject'
  | 'enable'
  | 'disable'
  | 'delete'
export function useManagement(resource: Resource, target: string, editing: boolean) {
  const [busy, setBusy] = useState<ManagementTarget>()
  const [error, fail] = useState('')
  const [tagError, tagFail] = useState('')
  const [report, inspect] = useState<PostContentAuditReport>()
  const [notice, setNotice] = useState('')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 2500)
    return () => clearTimeout(timer)
  }, [notice])
  async function run(action: Action, values: object, kind: ManagementTarget = resource) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    const reject = kind === 'tags' ? tagFail : fail
    setBusy(kind)
    reject('')
    inspect(undefined)
    let navigating = false
    try {
      const response = await fetch(blogApi(`${managePath(kind)}/${action}`), {
        method: 'POST',
        signal,
        ...encode(values),
      })
      const result = await response.json()
      if (signal.aborted) return
      if (!response.ok) {
        if (result.audit) inspect(result.audit)
        else if (kind === 'tags' && response.status === 409) reject('标签名称或 Slug 已存在。')
        else reject(messages[response.status] ?? '提交结果未确认，请先核对当前记录。')
        return
      }
      if (action === 'audit') return inspect(result)
      if (kind === 'tags') return result.id as string
      const id = editing && action !== 'delete' ? result.id : undefined
      window.location.assign(destination(target, { id }))
      navigating = true
    } catch {
      if (!signal.aborted) reject('网络异常，操作结果未确认。请先核对当前记录再重试。')
    } finally {
      if (!navigating) {
        active.current = null
        if (!signal.aborted) setBusy(undefined)
      }
    }
  }
  async function copy(id: string) {
    try {
      await navigator.clipboard.writeText(id)
      setNotice('已复制 ID')
    } catch {
      setNotice(id)
    }
  }
  return { resource, target, editing, run, busy, error, fail, tagError, tagFail, report, inspect, notice, copy }
}
export type Management = ReturnType<typeof useManagement>

export function ActionFeedback({
  manager,
  locate,
}: {
  manager: Management
  locate?: (line: number, column: number) => void
}) {
  const { notice, report, inspect } = manager
  return (
    <>
      {notice && (
        <Alert
          role="status"
          className="pointer-events-none fixed inset-x-0 bottom-6 z-[60] mx-auto w-fit max-w-[95vw] py-2 shadow-md"
        >
          <AlertDescription className="break-all text-foreground">{notice}</AlertDescription>
        </Alert>
      )}
      {report && (
        <Dialog open onOpenChange={() => inspect(undefined)}>
          <DialogContent data-ui-theme="control" className="max-h-[84dvh] overflow-y-auto wrap-anywhere sm:max-w-xl">
            <DialogHeader className="pr-5 text-left">
              <DialogTitle className="m-0 flex items-center gap-2">
                {report.publishable ? (
                  <CircleCheck className="size-5 text-emerald-600" />
                ) : (
                  <CircleAlert className="size-5 text-destructive" />
                )}
                {report.publishable ? '检查通过，可以发布' : '有阻止发布的问题'}
              </DialogTitle>
              <DialogDescription className="sr-only">文章检查结果</DialogDescription>
            </DialogHeader>
            {report.findings.map(({ ruleId, field, source, message, suggestion, severity: level, location }) => (
              <div
                key={`${ruleId}-${location?.line}-${location?.column}-${message}`}
                className="flex min-w-0 flex-col gap-1.5"
              >
                <Separator className="mb-2" />
                <div className="flex items-center gap-2">
                  <Badge variant={level === 'block' ? 'destructive' : 'secondary'}>{severity[level]}</Badge>
                  <span className="text-sm font-medium">{message}</span>
                </div>
                <span className="text-sm text-muted-foreground">{suggestion}</span>
                <span className="text-xs text-muted-foreground">
                  {field} · {ruleId} · {source}
                  {location && ` · 第 ${location.line} 行，第 ${location.column} 列`}
                </span>
                {locate && field === 'content' && location && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="self-start"
                    onClick={() => {
                      inspect(undefined)
                      locate(location.line, location.column)
                    }}
                  >
                    定位到正文
                    <ArrowRight />
                  </Button>
                )}
              </div>
            ))}
            <div className="flex justify-end">
              <Button size="sm" onClick={() => inspect(undefined)}>
                返回
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

export function RecordActions({
  manager,
  row,
  dirty = false,
  preview,
}: {
  manager: Management
  row: Row
  dirty?: boolean
  preview?: () => void
}) {
  const { resource, target, editing, busy, run, copy } = manager
  const [confirm, setConfirm] = useState(false)
  const url = destination(target, { id: row.id })
  const key = { id: row.id }
  const name = rowTitle(row).slice(0, 25)
  const published = 'title' in row && row.status === 'published'
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={!!busy}
            aria-label={`更多操作 · ${name}`}
            className="text-muted-foreground max-sm:size-10"
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" data-ui-theme="control" className="w-40 [&_[role=menuitem]]:max-sm:min-h-10">
          <DropdownMenuGroup>
            {!editing && (
              <DropdownMenuItem asChild>
                <ButtonLink variant="ghost" className="h-auto w-full justify-start font-normal" href={url}>
                  <SquarePen />
                  {resource === 'comments' ? '审核与回复' : '编辑'}
                </ButtonLink>
              </DropdownMenuItem>
            )}
            {'title' in row && (
              <>
                {published ? (
                  <DropdownMenuItem asChild disabled={dirty}>
                    <ButtonLink
                      variant="ghost"
                      className="h-auto w-full justify-start font-normal"
                      href={blogPath(`${resource}/${row.slug}`)}
                    >
                      <ArrowUpRight />
                      查看公开页面
                    </ButtonLink>
                  </DropdownMenuItem>
                ) : preview ? (
                  <DropdownMenuItem onSelect={preview}>
                    <Eye />
                    预览
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem asChild>
                    <ButtonLink
                      variant="ghost"
                      className="h-auto w-full justify-start font-normal"
                      href={`${url}#preview`}
                    >
                      <Eye />
                      预览
                    </ButtonLink>
                  </DropdownMenuItem>
                )}
                {!published && !editing && (
                  <DropdownMenuItem onSelect={() => run('publish', key)}>
                    <Send />
                    发布
                  </DropdownMenuItem>
                )}
                {row.status !== 'archived' && (
                  <DropdownMenuItem disabled={dirty} onSelect={() => run('archive', key)}>
                    <Archive />
                    归档
                  </DropdownMenuItem>
                )}
              </>
            )}
            {'postId' in row && (
              <>
                {row.status !== 'approved' && (
                  <DropdownMenuItem disabled={dirty} onSelect={() => run('approve', key)}>
                    <Check />
                    通过
                  </DropdownMenuItem>
                )}
                {row.status !== 'rejected' && (
                  <DropdownMenuItem disabled={dirty} onSelect={() => run('reject', key)}>
                    <X />
                    拒绝
                  </DropdownMenuItem>
                )}
                {row.replyContent && (
                  <DropdownMenuItem disabled={dirty} onSelect={() => run('reply', { ...key, replyContent: null })}>
                    <Reply />
                    清除回复
                  </DropdownMenuItem>
                )}
              </>
            )}
            {'enabled' in row && (
              <DropdownMenuItem disabled={dirty} onSelect={() => run(row.enabled ? 'disable' : 'enable', key)}>
                {row.enabled ? (
                  <>
                    <Unlink />
                    停用
                  </>
                ) : (
                  <>
                    <Link2 />
                    启用
                  </>
                )}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => copy(row.id)}>
              <Copy />
              复制 ID
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {!published && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem variant="destructive" disabled={dirty} onSelect={() => setConfirm(true)}>
                  <Trash2 />
                  删除
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {confirm && (
        <AlertDialog open onOpenChange={setConfirm}>
          <AlertDialogContent data-ui-theme="control" className="wrap-anywhere">
            <AlertDialogHeader>
              <AlertDialogTitle>删除「{name}」？</AlertDialogTitle>
              <AlertDialogDescription>{deletion[resource]}操作无法撤销。</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => run('delete', key)}>
                确认删除
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  )
}
