'use client'

import { Button } from '@9z/ui-shared/button'
import { Dialog, DialogTrigger, DialogContent, DialogTitle } from '@9z/ui-shared/dialog'
import { Input } from '@9z/ui-shared/input'
import { Spinner } from '@9z/ui-shared/spinner'
import { z } from 'zod'
import Search from 'lucide-react/icons/search'
import { useEffect, useRef, useState } from 'react'
import { blogApi, postPath } from '../protocol/routes.js'

type Result = { id: string; slug: string; title: string; summary: string | null }
export function BlogSearch() {
  const [open, setOpen] = useState(false)
  const [request, setRequest] = useState({ query: '' })
  const [items, setItems] = useState<Result[]>([])
  const length = z.util.codePointLength(request.query.trim())
  const [index, setIndex] = useState(0)
  const [state, setState] = useState<'idle' | 'busy' | 'ready' | 'failed'>('idle')
  const links = useRef<Array<HTMLAnchorElement | null>>([])
  const trigger = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        !document.querySelector('[role=alertdialog]') &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault()
        trigger.current?.click()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  useEffect(() => {
    const value = request.query.trim()
    if (!open || length < 2 || length > 100) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${blogApi('search')}?${new URLSearchParams({ q: value })}`, { signal })
        if (!response.ok) throw new Error()
        const result = await response.json()
        if (!signal.aborted) {
          setItems(result.items)
          setState('ready')
        }
      } catch {
        if (!signal.aborted) setState('failed')
      }
    }, 320)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [request, open, length])
  function change(value: string) {
    setItems([])
    setRequest({ query: value })
    setIndex(0)
    const length = z.util.codePointLength(value.trim())
    setState(length < 2 || length > 100 ? 'idle' : 'busy')
  }
  const close = () => {
    setOpen(false)
    change('')
  }
  return (
    <Dialog open={open} onOpenChange={value => (value ? setOpen(true) : close())}>
      <DialogTrigger asChild>
        <Button
          ref={trigger}
          aria-label="搜索文章"
          variant="ghost"
          size="sm"
          className="h-11 gap-2 text-muted-foreground hover:bg-transparent has-[>svg]:px-0"
          title="搜索 (Ctrl/⌘ K)"
        >
          <Search />
          <span className="hidden sm:inline">搜索</span>
          <kbd className="ml-1 hidden rounded border px-1.5 py-0.5 font-home text-xs sm:inline">⌘ K</kbd>
        </Button>
      </DialogTrigger>
      <DialogContent
        data-ui-theme="site"
        aria-describedby={undefined}
        onOpenAutoFocus={event => {
          event.preventDefault()
          input.current?.focus()
        }}
        className="box-border gap-4 font-home sm:max-w-[35rem]"
      >
        <DialogTitle>搜索文章</DialogTitle>
        <Input
          type="search"
          ref={input}
          aria-label="搜索文章"
          className="box-border border-solid"
          placeholder="输入标题或正文关键词"
          value={request.query}
          onChange={e => change(e.target.value)}
          onKeyDown={e => {
            if (!items.length) return
            if (e.key === 'Enter') {
              e.preventDefault()
              links.current[index]?.click()
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
              setIndex(next)
              links.current[next]?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
        <div aria-live="polite" className="flex max-h-[55dvh] flex-col gap-1 overflow-y-auto text-sm">
          {state === 'idle' && <span className="text-muted-foreground">请输入 2 至 100 个字符</span>}
          {state === 'busy' && <Spinner aria-label="搜索中" />}
          {state === 'failed' && (
            <Button
              variant="outline"
              onClick={() => {
                setState('busy')
                setRequest({ query: request.query })
              }}
            >
              搜索失败，重试
            </Button>
          )}
          {state === 'ready' && !items.length && <span>没有找到相关文章</span>}
          {items.map((post, i) => (
            <a
              ref={el => {
                links.current[i] = el
              }}
              href={postPath(post)}
              onClick={close}
              key={post.id}
              aria-current={i === index}
              className="flex flex-col gap-1 rounded-md px-3 py-2.5 wrap-anywhere text-inherit no-underline hover:bg-muted aria-[current=true]:bg-muted"
            >
              <strong>{post.title}</strong>
              <span className="line-clamp-2 text-muted-foreground">{post.summary}</span>
            </a>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
