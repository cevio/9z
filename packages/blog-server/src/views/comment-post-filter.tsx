'use client'

import { AdminPagination } from '@9z/admin-server/pagination'
import { Button } from '@9z/ui-shared/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@9z/ui-shared/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@9z/ui-shared/popover'
import { Spinner } from '@9z/ui-shared/spinner'
import ChevronDown from 'lucide-react/icons/chevron-down'
import Search from 'lucide-react/icons/search'
import X from 'lucide-react/icons/x'
import { useEffect, useState } from 'react'
import { blogApi, managePath } from '../protocol/routes.js'
import type { PostOptionsPage } from '../protocol/views.js'
import { publication } from './management-actions.js'

type FilterProps = {
  postId: string | null
  postTitle: string | null
  onChange: (id?: string) => void
}

function PostPicker({ postId, onChange }: Pick<FilterProps, 'postId' | 'onChange'>) {
  const [filter, setFilter] = useState({ term: '', page: 1 })
  const [result, setResult] = useState<PostOptionsPage | 'error'>()
  useEffect(() => {
    const { term, page } = filter
    const query = term.trim()
    const controller = new AbortController()
    const { signal } = controller
    setResult(undefined)
    async function load() {
      try {
        const response = await fetch(blogApi(`${managePath('posts')}/options`), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: query || undefined, page }),
          signal,
        })
        const data: PostOptionsPage | 'error' = response.ok ? await response.json() : 'error'
        if (!signal.aborted) setResult(data)
      } catch {
        if (!signal.aborted) setResult('error')
      }
    }
    const timer = setTimeout(load, query && page === 1 ? 220 : 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [filter])

  return (
    <>
      <InputGroup className="h-9">
        <InputGroupInput
          type="search"
          aria-label="搜索文章标题"
          placeholder="搜索文章标题"
          maxLength={200}
          value={filter.term}
          onChange={event => setFilter({ term: event.target.value, page: 1 })}
        />
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
      </InputGroup>
      {!result ? (
        <Spinner className="mx-auto my-6" />
      ) : result === 'error' ? (
        <div role="alert" className="flex items-center justify-center gap-2 py-4 text-sm">
          无法获取文章
          <Button size="sm" variant="outline" onClick={() => setFilter({ ...filter })}>
            重试
          </Button>
        </div>
      ) : !result.total ? (
        <span role="status" className="py-5 text-center text-sm text-muted-foreground">
          {filter.term.trim() ? '没有匹配的文章' : '暂无文章'}
        </span>
      ) : (
        <>
          <div className="flex max-h-72 min-h-0 flex-col gap-0.5 overflow-y-auto">
            {result.items.map(post => (
              <Button
                key={post.id}
                variant={post.id === postId ? 'secondary' : 'ghost'}
                className="h-auto w-full items-center justify-between gap-3 px-2 py-2 text-left"
                onClick={() => onChange(post.id)}
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate">{post.title}</span>
                  <span className="truncate text-xs font-normal text-muted-foreground">/{post.slug}</span>
                </span>
                <span className="shrink-0 text-xs font-normal text-muted-foreground">{publication[post.status]}</span>
              </Button>
            ))}
          </div>
          <AdminPagination
            label="选择文章分页"
            page={result.page}
            pageSize={result.pageSize}
            total={result.total}
            onPageChange={page => setFilter({ ...filter, page })}
          />
        </>
      )}
    </>
  )
}

export function CommentPostFilter({ postId, postTitle, onChange }: FilterProps) {
  const title = postId ? (postTitle ?? '文章不存在') : '按文章筛选'
  return (
    <div className="flex min-w-0 max-w-full items-center gap-1">
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" title={title} className="max-w-56 min-w-0 max-sm:min-h-10">
            <Search className="text-muted-foreground" />
            <span className="truncate">{title}</span>
            <ChevronDown className="text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          aria-label="选择文章"
          data-ui-theme="control"
          align="end"
          collisionPadding={12}
          className="flex max-h-(--radix-popover-content-available-height) w-96 max-w-[calc(100vw-1.5rem)] flex-col gap-2 p-2"
        >
          <PostPicker postId={postId} onChange={onChange} />
        </PopoverContent>
      </Popover>
      {postId && (
        <Button aria-label="清除文章筛选" variant="ghost" size="icon-sm" onClick={() => onChange()}>
          <X />
        </Button>
      )}
    </div>
  )
}
