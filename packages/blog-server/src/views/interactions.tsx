'use client'

import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { FieldError } from '@9z/ui-shared/field'
import { SiteAvatar } from '@9z/ui-shared/site-header'
import { Spinner } from '@9z/ui-shared/spinner'
import { ButtonLink } from '@9z/ui-shared/button-link'
import Eye from 'lucide-react/icons/eye'
import PenLine from 'lucide-react/icons/pen-line'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import Bold from 'lucide-react/icons/bold'
import Italic from 'lucide-react/icons/italic'
import Quote from 'lucide-react/icons/quote'
import CodeXml from 'lucide-react/icons/code-xml'
import Link2 from 'lucide-react/icons/link-2'
import List from 'lucide-react/icons/list'
import ListOrdered from 'lucide-react/icons/list-ordered'
import { Textarea } from '@9z/ui-shared/textarea'
import { z } from 'zod'
import Heart from 'lucide-react/icons/heart'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { commentAuthorName, type CommentView, type LinesData } from '../protocol/views.js'
import { blogApi } from '../protocol/routes.js'
import { BlogSelect, commentOrders } from './blog-select.js'
import { MarkdownContent } from './markdown.js'

type Article = Extract<LinesData['main'], { kind: 'posts' }>
type Order = 'asc' | 'desc'

function useRequest() {
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => active.current?.abort(), [])
  async function run(task: (signal: AbortSignal) => Promise<void>, message: string) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError('')
    try {
      await task(controller.signal)
    } catch {
      if (!controller.signal.aborted) setError(message)
    } finally {
      active.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return { busy, error, run }
}

export function Likes({
  slug,
  initial,
  loginHref,
}: {
  slug: string
  loginHref?: string
  initial: NonNullable<Article['engagement']>
}) {
  const [state, setState] = useState({ liked: initial.viewerState === 'liked', likeCount: initial.likeCount })
  const { busy, run, error } = useRequest()
  if (loginHref)
    return (
      <ButtonLink size="sm" variant="outline" href={loginHref} aria-label="登录后可点赞" title="登录后可点赞">
        <Heart />
        {state.likeCount}
      </ButtonLink>
    )
  const unavailable = initial.viewerState === 'unavailable'
  function toggle() {
    return run(async signal => {
      const result = await fetch(`${blogApi('likes')}?slug=${slug}`, {
        method: state.liked ? 'DELETE' : 'PUT',
        signal,
      })
      if (!result.ok) throw new Error()
      const next = await result.json()
      if (!signal.aborted) setState(next)
    }, '点赞操作失败，请重试。')
  }
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
      <Button
        variant="outline"
        size="sm"
        disabled={busy || unavailable}
        title={unavailable ? '暂时无法验证身份' : state.liked ? '取消点赞' : '点赞'}
        onClick={toggle}
        aria-pressed={state.liked}
        aria-label={state.liked ? '取消点赞' : '点赞'}
      >
        {busy ? (
          <Spinner />
        ) : (
          <Heart className={state.liked ? 'text-site-mark' : ''} fill={state.liked ? 'currentColor' : 'none'} />
        )}{' '}
        {state.likeCount}
      </Button>
      {unavailable && <span>暂时无法验证身份</span>}
      {error && <FieldError>{error}</FieldError>}
    </div>
  )
}

const formats = [
  ['加粗', Bold, '**', '**'],
  ['斜体', Italic, '*', '*'],
  ['引用', Quote, '> ', ''],
  ['代码', CodeXml, '`', '`'],
  ['链接', Link2, '[', '](https://)'],
  ['有序列表', ListOrdered, '1. ', ''],
  ['无序列表', List, '- ', ''],
] as const

function Composer({
  busy,
  onSend,
  review,
}: {
  busy: boolean
  review: LinesData['preferences']['review']
  onSend: (text: string, clear: () => void) => void
}) {
  const [value, setValue] = useState('')
  const [preview, setPreview] = useState(false)
  const length = z.util.codePointLength(value)
  const input = useRef<HTMLTextAreaElement>(null)
  function surround(prefix: string, suffix: string) {
    const node = input.current
    if (!node) return
    const { selectionStart: start, selectionEnd: end } = node
    const next = value.slice(0, start) + prefix + value.slice(start, end) + suffix + value.slice(end)
    if (z.util.codePointLength(next) > 2000) return
    setValue(next)
    node.focus()
    requestAnimationFrame(() => node.setSelectionRange(start + prefix.length, end + prefix.length))
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSend(value.trim(), () => {
      setValue('')
      setPreview(false)
    })
  }
  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-3">
      <div className="rounded-xl border p-2 focus-within:border-ring min-[370px]:p-3">
        <div className="flex items-center justify-between gap-1 max-[370px]:[&_button]:size-7">
          <div className="flex">
            {formats.map(([label, Icon, prefix, suffix]) => (
              <Button
                type="button"
                key={label}
                size="icon-sm"
                variant="ghost"
                disabled={preview || busy}
                aria-label={label}
                title={label}
                onClick={() => surround(prefix, suffix)}
                className="text-muted-foreground"
              >
                <Icon />
              </Button>
            ))}
          </div>
          <Button
            type="button"
            size="icon-sm"
            variant={preview ? 'secondary' : 'ghost'}
            aria-label={preview ? '编辑评论' : '预览评论'}
            title={preview ? '编辑评论' : '预览评论'}
            onClick={() => setPreview(!preview)}
          >
            {preview ? <PenLine /> : <Eye />}
          </Button>
        </div>
        {preview ? (
          <div className="lines-markdown min-h-28 px-2 py-3 text-sm">
            <MarkdownContent allowImages={false}>{value || '还没有输入内容。'}</MarkdownContent>
          </div>
        ) : (
          <Textarea
            ref={input}
            value={value}
            disabled={busy}
            onChange={e => setValue(e.target.value)}
            aria-invalid={length > 2000}
            aria-label="评论内容"
            placeholder="写下你的想法，支持 Markdown"
            className="min-h-28 resize-y border-0 p-2 shadow-none focus-visible:ring-0"
          />
        )}
        <div className="mt-2 flex flex-wrap items-center justify-end gap-3">
          {review !== '直接显示' && (
            <span className="mr-auto pl-2 text-xs text-muted-foreground">
              {review === '全部需审核' ? '审核通过后公开' : '首次评论需审核'}
            </span>
          )}
          <span className="text-xs text-muted-foreground">{length} / 2000</span>
          <Button type="submit" size="sm" disabled={busy || !value.trim() || length > 2000}>
            {busy && <Spinner />}发表评论
          </Button>
        </div>
      </div>
      {length > 2000 && <FieldError>评论不能超过 2000 个字符。</FieldError>}
    </form>
  )
}

function Comment({ item }: { item: CommentView }) {
  const { user } = item
  const name = commentAuthorName(user)
  return (
    <article className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 border-b py-6 text-[15px]">
      <header className="col-span-2 grid grid-cols-subgrid items-center">
        <SiteAvatar src={user.avatar} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <strong className="text-sm font-semibold text-foreground">
            {user.homepage ? (
              <a href={user.homepage} target="_blank" rel="noopener noreferrer">
                {name}
              </a>
            ) : (
              name
            )}
          </strong>
          {item.pendingReview && <Badge variant="secondary">待审核</Badge>}
          <time dateTime={item.createdAt}>{item.createdAt.slice(0, 10).replaceAll('-', '.')}</time>
          {item.location && <span>{item.location}</span>}
          {item.client && <span>{item.client}</span>}
        </div>
      </header>
      {user.bio && <p className="col-start-2 text-xs text-muted-foreground">{user.bio}</p>}
      <div className="lines-markdown col-start-2 min-w-0">
        <MarkdownContent>{item.content}</MarkdownContent>
      </div>
      {item.replyContent && item.repliedAt && (
        <div className="lines-markdown col-start-2 mt-2 border-l-2 pl-4 text-sm/7">
          <strong>站长回复</strong>{' '}
          <time className="ml-2 text-xs text-muted-foreground" dateTime={item.repliedAt}>
            {item.repliedAt.slice(0, 10).replaceAll('-', '.')}
          </time>
          <MarkdownContent>{item.replyContent}</MarkdownContent>
        </div>
      )}
    </article>
  )
}

export function Comments({
  enabled,
  review,
  loginHref,
  slug,
  initial,
  access,
}: {
  slug: string
  enabled: boolean
  review: LinesData['preferences']['review']
  loginHref?: string
  initial: Article['comments']
  access: LinesData['access']
}) {
  const [page, setPage] = useState(initial)
  const [notice, setNotice] = useState('')
  const [order, setOrder] = useState<Order>('desc')
  const { busy, error, run } = useRequest()
  const url = `${blogApi('comments')}?slug=${slug}`
  function load(next: Order, cursor?: string) {
    return run(async signal => {
      const response = await fetch(`${url}&order=${next}${cursor ? `&cursor=${cursor}` : ''}`, { signal })
      if (!response.ok) throw new Error()
      const result: Pick<Article['comments'], 'items' | 'nextCursor'> = await response.json()
      if (signal.aborted) return
      // In ascending order, new submissions can already be visible beyond the last server cursor.
      const previous = cursor ? page.items : []
      const start = previous.findIndex(row => row.id === cursor) + 1
      const items = new Map(previous.slice(0, start).map(row => [row.id, row]))
      for (const row of result.items) items.set(row.id, row)
      for (const row of previous.slice(start)) {
        if (!items.has(row.id)) items.set(row.id, row)
      }
      setPage({ ...page, ...result, items: [...items.values()] })
      setOrder(next)
    }, '评论读取失败，请重试。')
  }
  function submit(content: string, clear: () => void) {
    return run(async signal => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content }),
        signal,
      })
      if (!response.ok) throw new Error()
      const comment: CommentView = await response.json()
      if (signal.aborted) return
      setNotice(comment.pendingReview ? '评论已提交，待审核。' : '评论已发表。')
      setPage({
        ...page,
        total: (page.total ?? page.items.length) + 1,
        items: order === 'desc' ? [comment, ...page.items] : [...page.items, comment],
      })
      clear()
    }, '评论提交未确认，请刷新核对后再试。')
  }
  return (
    <section id="comments" className="mt-12 scroll-mt-8">
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-xl font-semibold">
          评论 <span className="ml-1 text-sm font-normal text-muted-foreground">{page.total ?? page.items.length}</span>
        </h2>
        <BlogSelect
          size="sm"
          label="评论排序"
          disabled={busy}
          value={order}
          options={commentOrders}
          onValueChange={value => load(value === 'asc' ? 'asc' : 'desc')}
        />
      </div>
      {!enabled ? (
        <p className="text-sm text-muted-foreground">评论已关闭。</p>
      ) : access === 'user' ? (
        <Composer busy={busy} onSend={submit} review={review} />
      ) : loginHref ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
          <span className="text-sm text-muted-foreground">登录后可发表评论。</span>
          <ButtonLink size="sm" variant="outline" href={loginHref}>
            登录评论
            <ArrowUpRight data-icon="inline-end" />
          </ButtonLink>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">暂时无法验证身份。</p>
      )}
      <div role="status" className="mt-3 text-sm empty:hidden">
        {notice}
      </div>
      {error && <FieldError>{error}</FieldError>}
      {page.items.map(item => (
        <Comment key={item.id} item={item} />
      ))}
      {!page.items.length && <p className="mt-6 text-sm text-muted-foreground">暂无评论</p>}
      {page.nextCursor && (
        <Button
          size="sm"
          className="mt-6"
          variant="outline"
          disabled={busy}
          onClick={() => load(order, page.nextCursor ?? undefined)}
        >
          {busy && <Spinner />}加载更多
        </Button>
      )}
    </section>
  )
}
