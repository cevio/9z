'use client'

import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { FieldError } from '@9z/ui-shared/field'
import { SiteAvatar } from '@9z/ui-shared/site-header'
import { Spinner } from '@9z/ui-shared/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@9z/ui-shared/tabs'
import { Textarea } from '@9z/ui-shared/textarea'
import { z } from 'zod'
import Heart from 'lucide-react/icons/heart'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { CommentView, LinesData } from '../protocol/views.js'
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

export function Likes({ slug, initial }: { slug: string; initial: NonNullable<Article['engagement']> }) {
  const [state, setState] = useState({ liked: initial.viewerState === 'liked', likeCount: initial.likeCount })
  const { busy, run, error } = useRequest()
  const hint =
    initial.viewerState === 'anonymous'
      ? '登录后可点赞'
      : initial.viewerState === 'unavailable'
        ? '暂时无法验证身份'
        : null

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
      <span>阅读 {initial.viewCount}</span>
      <Button
        variant="outline"
        disabled={busy || !!hint}
        onClick={toggle}
        aria-pressed={state.liked}
        aria-label={state.liked ? '取消点赞' : '点赞'}
      >
        {busy ? <Spinner /> : <Heart fill={state.liked ? 'currentColor' : 'none'} />} {state.likeCount}
      </Button>
      {hint}
      {error && <FieldError>{error}</FieldError>}
    </div>
  )
}

const formats = [
  ['加粗', '**', '**'],
  ['斜体', '*', '*'],
  ['引用', '> ', ''],
  ['代码', '`', '`'],
  ['链接', '[', '](https://)'],
  ['有序列表', '1. ', ''],
  ['无序列表', '- ', ''],
]

function Composer({ busy, onSend }: { busy: boolean; onSend: (text: string, clear: () => void) => void }) {
  const [value, setValue] = useState('')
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
    onSend(value.trim(), () => setValue(current => (current === value ? '' : current)))
  }
  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-3">
      <Tabs defaultValue="edit">
        <TabsList aria-label="评论模式">
          <TabsTrigger value="edit">编辑</TabsTrigger>
          <TabsTrigger value="preview">预览</TabsTrigger>
        </TabsList>
        <TabsContent value="edit">
          <div className="mb-2 flex flex-wrap gap-1">
            {formats.map(([label, prefix, suffix]) => (
              <Button key={label} type="button" variant="ghost" size="sm" onClick={() => surround(prefix, suffix)}>
                {label}
              </Button>
            ))}
          </div>
          <Textarea
            ref={input}
            value={value}
            onChange={e => setValue(e.target.value)}
            className="min-h-32"
            aria-label="评论内容"
            placeholder="写下你的想法，支持 Markdown"
          />
        </TabsContent>
        <TabsContent value="preview" className="lines-markdown min-h-32">
          <MarkdownContent allowImages={false}>{value}</MarkdownContent>
        </TabsContent>
      </Tabs>
      <div className="flex items-center justify-end gap-3">
        <span className="text-xs text-muted-foreground">{length} / 2000</span>
        <Button type="submit" disabled={busy || !value.trim() || length > 2000}>
          {busy && <Spinner />}发表评论
        </Button>
      </div>
    </form>
  )
}

function Comment({ item }: { item: CommentView }) {
  const { user } = item
  const name = user.displayName || '读者'
  return (
    <article className="border-0 border-b border-solid border-border py-5 text-sm">
      <header className="flex flex-wrap items-center gap-2 text-muted-foreground">
        <SiteAvatar src={user.avatar} />
        <strong className="text-foreground">
          {user.homepage ? (
            <a href={user.homepage} target="_blank" rel="noopener noreferrer">
              {name}
            </a>
          ) : (
            name
          )}
        </strong>
        {item.pendingReview && <Badge variant="secondary">待审核</Badge>}
        <time dateTime={item.createdAt}>{item.createdAt.slice(0, 10)}</time>
        {item.location && <span>{item.location}</span>}
        {item.client && <span>{item.client}</span>}
      </header>
      {user.bio && <p className="text-muted-foreground">{user.bio}</p>}
      <div className="lines-markdown">
        <MarkdownContent>{item.content}</MarkdownContent>
      </div>
      {item.replyContent && item.repliedAt && (
        <div className="lines-markdown rounded-lg bg-muted p-4">
          <strong>站长回复</strong> <time dateTime={item.repliedAt}>{item.repliedAt.slice(0, 10)}</time>
          <MarkdownContent>{item.replyContent}</MarkdownContent>
        </div>
      )}
    </article>
  )
}

export function Comments({
  slug,
  initial,
  access,
}: {
  slug: string
  initial: Article['comments']
  access: LinesData['access']
}) {
  const [page, setPage] = useState(initial)
  const [order, setOrder] = useState<Order>('desc')
  const { busy, error, run } = useRequest()
  const url = `${blogApi('comments')}?slug=${slug}`
  function load(next: Order, cursor?: string) {
    return run(async signal => {
      const response = await fetch(`${url}&order=${next}${cursor ? `&cursor=${cursor}` : ''}`, { signal })
      if (!response.ok) throw new Error()
      const result: Article['comments'] = await response.json()
      if (signal.aborted) return
      // In ascending order, new submissions can already be visible beyond the last server cursor.
      const previous = cursor ? page.items : []
      const start = previous.findIndex(row => row.id === cursor) + 1
      const items = new Map(previous.slice(0, start).map(row => [row.id, row]))
      for (const row of result.items) items.set(row.id, row)
      for (const row of previous.slice(start)) {
        if (!items.has(row.id)) items.set(row.id, row)
      }
      setPage({ ...result, items: [...items.values()] })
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
      setPage({ ...page, items: order === 'desc' ? [comment, ...page.items] : [...page.items, comment] })
      clear()
    }, '评论提交未确认，请刷新核对后再试。')
  }
  return (
    <section id="comments" className="mt-12 scroll-mt-24">
      <div className="mb-6 flex items-center justify-between">
        <h2 className="m-0 text-xl">评论</h2>
        <BlogSelect
          label="评论排序"
          disabled={busy}
          value={order}
          options={commentOrders}
          onValueChange={value => load(value === 'asc' ? 'asc' : 'desc')}
        />
      </div>
      {access === 'user' ? (
        <Composer busy={busy} onSend={submit} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {access === 'guest' ? '登录后可发表评论。' : '暂时无法验证身份。'}
        </p>
      )}
      {error && <FieldError>{error}</FieldError>}
      {page.items.map(item => (
        <Comment key={item.id} item={item} />
      ))}
      {!page.items.length && <p className="text-muted-foreground">暂无评论</p>}
      {page.nextCursor && (
        <Button
          className="mt-4"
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
