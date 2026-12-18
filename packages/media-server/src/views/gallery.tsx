'use client'
import { useEffect, useState, useRef, useCallback } from 'react'
import { Button } from '@9z/ui-shared/button'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { AspectRatio } from '@9z/ui-shared/aspect-ratio'
import { Badge } from '@9z/ui-shared/badge'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { ButtonGroup, ButtonGroupText } from '@9z/ui-shared/button-group'
import { Dialog } from '@9z/ui-shared/dialog'
import { Empty, EmptyHeader, EmptyTitle, EmptyContent, EmptyDescription, EmptyMedia } from '@9z/ui-shared/empty'
import { Item, ItemContent, ItemTitle, ItemDescription, ItemGroup } from '@9z/ui-shared/item'
import { Toggle } from '@9z/ui-shared/toggle'
import Tags from 'lucide-react/icons/tags'
import { Spinner } from '@9z/ui-shared/spinner'
import ChevronLeft from 'lucide-react/icons/chevron-left'
import ChevronRight from 'lucide-react/icons/chevron-right'
import ArrowLeft from 'lucide-react/icons/arrow-left'
import Play from 'lucide-react/icons/play'
import Images from 'lucide-react/icons/images'
import { sectionKind, viewPath } from '../protocol/routes.js'
import { video } from '../protocol/media.js'
import type { PrivatePage, MediaPage, MediaFile, Visibility, TagInfo } from '../protocol/views.js'
import { message } from './request.js'
import { useMediaSession } from './session.js'
import { MediaToolbar } from './toolbar.js'
import { Stage, Preview, useKeys } from './preview.js'
import {
  Cover,
  VisibilityLabel,
  VisibilityFilter,
  FilterSelect,
  MediaErrorAlert,
  date,
  type VideoMetadata,
} from './controls.js'
import { FilePanel, Share, VisibilityMenu, type SharedLink } from './details.js'

export function Gallery({ page }: { page: PrivatePage }) {
  const { request } = useMediaSession()
  const { section, tagId } = page
  const [tags, setTags] = useState(page.tags)
  const [visibility, filter] = useState<Visibility>()
  const [list, set] = useState<MediaPage>(page.list)
  const [selected, select] = useState(0)
  const [thumbRetry, retryThumb] = useState(0)
  const [notice, say] = useState('')
  const [loading, wait] = useState(false)
  const [error, fail] = useState('')
  const [preview, showPreview] = useState(false)
  const [playback, setPlayback] = useState<VideoMetadata>()
  const [link, share] = useState<SharedLink>()
  const [reload, tick] = useState(0)
  const strip = useRef<HTMLElement>(null)
  const current = useRef<AbortController | null>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const suppress = useRef(false)
  const { items, nextCursor } = list
  const file = items[selected]
  const kind = sectionKind(section)
  const load = useCallback(
    (cursor?: string) => {
      current.current?.abort()
      const c = new AbortController()
      current.current = c
      wait(true)
      fail('')
      request<MediaPage>('list', { kind, tagId, visibility, cursor }, c.signal)
        .then(next => {
          if (c.signal.aborted) return
          set(before => (cursor ? { ...next, items: [...before.items, ...next.items] } : next))
          if (!cursor) select(0)
        })
        .catch(e => {
          if (!c.signal.aborted) fail(message(e))
        })
        .finally(() => {
          if (!c.signal.aborted) wait(false)
        })
    },
    [kind, tagId, visibility, request],
  )
  useEffect(() => {
    if (reload) load()
    return () => current.current?.abort()
  }, [reload, load])
  function refresh(value?: Visibility) {
    filter(value)
    set({ items: [], nextCursor: null })
    select(0)
    showPreview(false)
    tick(n => n + 1)
  }
  const more = useCallback(() => {
    if (nextCursor && !loading && !error) load(nextCursor)
  }, [load, nextCursor, loading, error])
  function step(delta: number) {
    if (items[selected + delta]) select(selected + delta)
  }
  useKeys(step, !preview)
  useEffect(() => {
    const el = strip.current,
      button = el?.children[selected] as HTMLElement | undefined
    if (!el || !button) return
    if (button.offsetLeft < el.scrollLeft || button.offsetLeft + button.offsetWidth > el.scrollLeft + el.clientWidth)
      el.scrollLeft = button.offsetLeft - (el.clientWidth - button.offsetWidth) / 2
    if (selected >= items.length - 2) more()
  }, [selected, items.length, more])
  const tagRequest = useRef<AbortController | null>(null)
  useEffect(() => () => tagRequest.current?.abort(), [])
  function refreshTags() {
    tagRequest.current?.abort()
    const c = new AbortController()
    tagRequest.current = c
    request<TagInfo[]>('tags', {}, c.signal)
      .then(next => {
        if (c.signal.aborted) return
        if (tagId && !next.some(t => t.id === tagId)) {
          location.replace(viewPath('tags'))
          return
        }
        setTags(next)
      })
      .catch(e => {
        if (!c.signal.aborted) say(message(e))
      })
  }
  function removed(cleaned: boolean) {
    say(cleaned ? '文件已永久删除' : '文件已隐藏，后台将重试清理')
    refreshTags()
    refresh(visibility)
  }
  function update(next: MediaFile) {
    if (tagId && !next.tags.some(t => t.id === tagId)) {
      refresh(visibility)
      return
    }
    if (visibility && !!next.shareId !== (visibility === 'public')) {
      refresh(visibility)
      return
    }
    set(s => ({ ...s, items: s.items.map(f => (f.id === next.id ? next : f)) }))
  }
  const title = tagId
    ? `# ${tags.find(t => t.id === tagId)?.name ?? '标签'}`
    : kind === 'image'
      ? '我的图片'
      : kind === 'video'
        ? '我的视频'
        : '我的媒体'
  const count = String(items.length) + (nextCursor ? '+' : '')
  const filters = (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 max-sm:justify-between sm:gap-3 max-[379px]:gap-1 max-[379px]:[&_[data-slot=toggle-group-item]]:px-2 max-[379px]:[&_[data-slot=select-trigger]]:px-2">
      <VisibilityFilter value={visibility} change={refresh} />
      <FilterSelect
        label="标签"
        theme="site"
        value={tagId}
        options={{ all: '全部标签', ...Object.fromEntries(tags.map(t => [t.id, t.name])) }}
        change={id => location.assign(id ? viewPath('tags', id) : viewPath('library'))}
      />
    </div>
  )
  return (
    <>
      <MediaToolbar section={section} count={tagId ? String(tags.length) : count}>
        {!tagId && filters}
      </MediaToolbar>
      {tagId ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <ButtonLink variant="outline" size="icon" aria-label="返回" href={viewPath('tags')}>
              <ArrowLeft />
            </ButtonLink>
            <h1 className="truncate text-2xl font-semibold tracking-tight sm:text-[28px]">{title}</h1>
            <Badge variant="secondary" className="tabular-nums">
              {count} 项
            </Badge>
          </div>
          {filters}
        </div>
      ) : (
        <h1 className="sr-only">{title}</h1>
      )}
      {notice && (
        <Alert role="status" className="mb-3">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {error && <MediaErrorAlert error={error} retry={() => load(nextCursor ?? undefined)} />}
      {!file ? (
        loading ? (
          <Spinner className="mx-auto mt-24" />
        ) : (
          !error && (
            <Empty className="min-h-[36vh]">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Images />
                </EmptyMedia>
                <EmptyTitle>{visibility ? '没有符合筛选条件的文件' : '这里还没有媒体'}</EmptyTitle>
              </EmptyHeader>
              <EmptyContent>
                {visibility ? (
                  <Button onClick={() => refresh()}>显示全部</Button>
                ) : (
                  <ButtonLink href={viewPath('upload')}>上传文件</ButtonLink>
                )}
              </EmptyContent>
            </Empty>
          )
        )
      ) : (
        <Dialog open={preview} onOpenChange={showPreview}>
          <div
            className="relative grid h-[clamp(280px,54dvh,770px)] grid-cols-1 grid-rows-1 place-items-center overflow-hidden rounded-xl bg-muted max-md:aspect-[4/3] max-md:h-auto"
            onTouchStart={e => {
              const t = e.touches[0]
              suppress.current = false
              touch.current =
                e.touches.length === 1 &&
                t.clientX > 26 &&
                t.clientX < innerWidth - 26 &&
                !(e.target as Element).closest('video')
                  ? { x: t.clientX, y: t.clientY }
                  : null
            }}
            onTouchEnd={e => {
              const from = touch.current
              touch.current = null
              if (!from) return
              const t = e.changedTouches[0],
                dx = t.clientX - from.x
              if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(t.clientY - from.y) * 1.6) {
                suppress.current = true
                step(dx > 0 ? -1 : 1)
                setTimeout(() => {
                  suppress.current = false
                }, 400)
              }
            }}
            onClickCapture={e => {
              if (suppress.current) e.stopPropagation()
            }}
          >
            <Stage key={file.id} file={file} onMetadata={setPlayback} />
            {!video(file.mediaType) && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/65 to-transparent p-4 pt-16 text-white sm:p-6 sm:pt-20">
                <h2 className="mr-9 truncate text-lg font-semibold max-[365px]:text-base sm:text-xl">
                  {file.filename}
                </h2>
                <p className="mt-1 mr-9 text-xs text-white/90">
                  {date(file.createdAt)} · {file.width} × {file.height}
                </p>
              </div>
            )}
          </div>
          <div className="my-3 flex flex-wrap items-center justify-between gap-2">
            <VisibilityMenu key={file.id} file={file} update={update} share={share} />
            <ButtonGroup aria-label="切换媒体" className="ml-auto">
              <Button variant="outline" size="icon" aria-label="上一项" disabled={!selected} onClick={() => step(-1)}>
                <ChevronLeft />
              </Button>
              <ButtonGroupText className="gap-1 bg-background px-3 text-[13px] tabular-nums max-sm:px-2">
                {selected + 1} / {items.length}
                {nextCursor ? ' +' : ''}
              </ButtonGroupText>
              <Button
                variant="outline"
                size="icon"
                aria-label="下一项"
                disabled={selected >= items.length - 1}
                onClick={() => step(1)}
              >
                <ChevronRight />
              </Button>
            </ButtonGroup>
          </div>
          <section
            ref={strip}
            aria-label="媒体缩略带"
            className="relative -mx-1.5 mb-5 flex gap-3 overflow-x-auto p-1.5 [scrollbar-width:thin]"
            onScroll={e => {
              const el = e.currentTarget
              if (el.scrollWidth - el.clientWidth - el.scrollLeft < 95) more()
            }}
          >
            {items.map((m, i) => (
              <Toggle
                key={m.id}
                pressed={file === m}
                aria-label={m.filename}
                className="relative h-16 w-24 shrink-0 overflow-hidden p-0 aria-pressed:ring-2 aria-pressed:ring-site-mark aria-pressed:ring-offset-2 sm:h-[74px] sm:w-28"
                onPressedChange={() => {
                  select(i)
                  retryThumb(n => n + 1)
                }}
                onFocus={() => {
                  if (i >= items.length - 2) more()
                }}
              >
                <Cover id={m.id} type={m.mediaType} retry={selected === i ? thumbRetry : undefined} />
                <VisibilityLabel open={!!m.shareId} overlay />
                {video(m.mediaType) && (
                  <Badge className="absolute right-1 bottom-1" aria-hidden="true">
                    <Play />
                  </Badge>
                )}
              </Toggle>
            ))}
            {nextCursor && (
              <Button variant="secondary" className="h-auto" disabled={loading} onClick={() => load(nextCursor)}>
                {loading ? <Spinner /> : '加载更多'}
              </Button>
            )}
          </section>
          <FilePanel
            key={file.id}
            file={file}
            tags={tags}
            duration={playback?.id === file.id ? playback.duration : undefined}
            update={update}
            removed={removed}
            refreshTags={refreshTags}
            share={share}
          />
          {preview && <Preview files={items} file={file} select={m => select(items.indexOf(m))} />}
        </Dialog>
      )}
      {link && <Share {...link} close={() => share(undefined)} />}
    </>
  )
}
export function TagsPage({ tags }: { tags: TagInfo[] }) {
  return (
    <>
      <MediaToolbar section="tags" count={String(tags.length)} />
      <h1 className="sr-only">我的标签</h1>
      {!tags.length ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Tags />
            </EmptyMedia>
            <EmptyTitle>还没有标签</EmptyTitle>
            <EmptyDescription>在媒体库的文件信息面板添加标签，方便下次按主题查找。</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <ButtonLink href={viewPath('library')}>去媒体库</ButtonLink>
          </EmptyContent>
        </Empty>
      ) : (
        <ItemGroup aria-label="我的标签" className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {tags.map((t, index) => (
            <li key={t.id} className="min-w-0">
              <Item asChild className="flex-col items-stretch p-0 pb-2 [a]:hover:bg-transparent">
                <a href={viewPath('tags', t.id)}>
                  <AspectRatio ratio={1.85} className="flex gap-0.5 overflow-hidden rounded-lg">
                    {t.covers?.map((m, i) => (
                      <Cover key={m.id} id={m.id} type={m.type} priority={index === 0 && i === 0} />
                    ))}
                  </AspectRatio>
                  <ItemContent className="min-w-0">
                    <ItemTitle className="max-w-full">
                      <span className="truncate"># {t.name}</span>
                      <Badge variant="secondary">{t.mediaCount}</Badge>
                    </ItemTitle>
                    <ItemDescription>
                      {t.imageCount} 张图片 · {t.videoCount} 个视频
                    </ItemDescription>
                  </ItemContent>
                </a>
              </Item>
            </li>
          ))}
        </ItemGroup>
      )}
    </>
  )
}
