'use client'
import { useCallback, useState, useEffect, useRef, type ComponentProps, type ReactNode } from 'react'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Badge } from '@9z/ui-shared/badge'
import { Field, FieldDescription, FieldLabel } from '@9z/ui-shared/field'
import { Textarea } from '@9z/ui-shared/textarea'
import { Spinner } from '@9z/ui-shared/spinner'
import { Skeleton } from '@9z/ui-shared/skeleton'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@9z/ui-shared/select'
import { ToggleGroup, ToggleGroupItem } from '@9z/ui-shared/toggle-group'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from '@9z/ui-shared/dialog'
import {
  AlertDialog,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from '@9z/ui-shared/alert-dialog'
import Globe from 'lucide-react/icons/globe'
import LockKeyhole from 'lucide-react/icons/lock-keyhole'
import CircleAlert from 'lucide-react/icons/circle-alert'
import Film from 'lucide-react/icons/film'
import FileImage from 'lucide-react/icons/file-image'
import FileType2 from 'lucide-react/icons/file-type-2'
import Scan from 'lucide-react/icons/scan'
import Clock3 from 'lucide-react/icons/clock-3'
import HardDrive from 'lucide-react/icons/hard-drive'
import CalendarDays from 'lucide-react/icons/calendar-days'
import Download from 'lucide-react/icons/download'
import Copy from 'lucide-react/icons/copy'
import RefreshCw from 'lucide-react/icons/refresh-cw'
import { apiPath } from '../protocol/routes.js'
import { video } from '../protocol/media.js'
import type { Visibility, MediaFile } from '../protocol/views.js'
import { message } from './request.js'

type Theme = 'site' | 'control'

export const bytes = (n: number) =>
  n >= 1073741824
    ? `${(n / 1073741824).toFixed(1)} GB`
    : n >= 1048576
      ? `${(n / 1048576).toFixed(1)} MB`
      : `${(n / 1024).toFixed(1)} KB`
const dateTime = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Shanghai',
})
export const date = (s: string) => dateTime.format(new Date(s))
export const imageUrl = (id: string, type: string) => apiPath(video(type) ? 'items/poster' : 'items/image', id)
export type VideoMetadata = { id: string; duration: number }

function usePlaybackRef(id: string, onMetadata?: (value: VideoMetadata) => void) {
  return useCallback(
    (player: HTMLVideoElement | null) => {
      if (!player) return
      const report = () => {
        if (Number.isFinite(player.duration)) onMetadata?.({ id, duration: player.duration })
      }
      if (onMetadata) {
        // The server-rendered player may already have metadata before hydration.
        report()
        player.addEventListener('durationchange', report)
      }
      return () => {
        player.removeEventListener('durationchange', report)
        player.pause()
        player.removeAttribute('src')
        player.removeAttribute('poster')
        player.load()
      }
    },
    [id, onMetadata],
  )
}
export function FilePreview({
  file,
  className,
  showPoster = true,
  onMetadata,
  recheck,
  children,
}: {
  file: MediaFile
  className: string
  showPoster?: boolean
  onMetadata?: (value: VideoMetadata) => void
  recheck?: () => void
  children?: ReactNode
}) {
  const [broken, fail] = useState(false)
  const playbackRef = usePlaybackRef(file.id, onMetadata)
  const isVideo = video(file.mediaType)
  function failed() {
    fail(true)
    recheck?.()
  }
  if (broken) {
    return (
      <MediaErrorAlert
        error={isVideo ? '播放失败，请重新载入' : '图片加载失败'}
        retry={() => {
          fail(false)
          recheck?.()
        }}
      />
    )
  }
  if (isVideo)
    return (
      <video
        ref={playbackRef}
        aria-label={file.filename}
        controls
        muted
        playsInline
        preload="metadata"
        className={className}
        src={apiPath('items/stream', file.id)}
        poster={showPoster ? imageUrl(file.id, file.mediaType) : undefined}
        onError={failed}
      />
    )
  return (
    <>
      <img
        src={imageUrl(file.id, file.mediaType)}
        alt={file.filename}
        fetchPriority="high"
        decoding="async"
        onError={failed}
        className={className}
      />
      {children}
    </>
  )
}

export function Cover({
  id,
  type,
  retry,
  priority = false,
}: {
  id: string
  type: string
  retry?: number
  priority?: boolean
}) {
  const [failed, fail] = useState(false)
  const [started, start] = useState(priority)
  const placeholder = useCallback((target: HTMLDivElement | null) => {
    if (!target) return
    // Native lazy loading can fetch the entire horizontal strip, including full-size originals.
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) start(true)
      },
      { rootMargin: '128px 0px' },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (retry) fail(false)
  }, [retry])
  if (!started && !priority) return <Skeleton ref={placeholder} className="size-full min-w-0 flex-1" />
  const Icon = video(type) ? Film : FileImage
  return failed ? (
    <span className="grid size-full min-w-0 flex-1 place-items-center bg-muted text-muted-foreground">
      <Icon aria-label={video(type) ? '暂无封面' : '图片不可用'} />
    </span>
  ) : (
    <img
      alt=""
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'low'}
      decoding="async"
      src={imageUrl(id, type)}
      className="size-full min-w-0 flex-1 object-cover"
      onError={() => fail(true)}
    />
  )
}
export function DownloadFile({ file, compact = false }: { file: MediaFile; compact?: boolean }) {
  return (
    <ButtonLink
      variant="outline"
      href={apiPath('items/download', file.id)}
      download={file.filename}
      title="下载原件"
      className={compact ? 'max-sm:w-9 max-sm:has-[>svg]:px-0 max-[375px]:w-8' : undefined}
    >
      <Download data-icon="inline-start" />
      <span className={compact ? 'max-sm:sr-only' : undefined}>下载原件</span>
    </ButtonLink>
  )
}

export function FileActions({
  shareId,
  children,
  copyLabel = '复制',
}: {
  shareId: MediaFile['shareId']
  children?: ReactNode
  copyLabel?: string
}) {
  const input = useRef<HTMLTextAreaElement>(null)
  const [status, say] = useState('')
  if (!shareId) return <DialogFooter>{children}</DialogFooter>

  const link = new URL(apiPath('public', shareId), window.location.origin).href
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      say('已复制外链')
    } catch {
      input.current?.select()
      say('请手动复制已选中的链接')
    }
  }
  return (
    <>
      <Field>
        <FieldLabel htmlFor="media-link">文件地址</FieldLabel>
        <Textarea
          ref={input}
          id="media-link"
          className="min-h-9 resize-none break-all"
          readOnly
          value={link}
          onFocus={e => e.target.select()}
        />
        {status && <FieldDescription role="status">{status}</FieldDescription>}
      </Field>
      <DialogFooter>
        {children ?? (
          <ButtonLink variant="outline" href={link} target="_blank" rel="noreferrer">
            打开外链
          </ButtonLink>
        )}
        <Button onClick={copy}>
          <Copy data-icon="inline-start" />
          {copyLabel}
        </Button>
      </DialogFooter>
    </>
  )
}

export function VisibilityLabel({ open, overlay = false }: { open: boolean; overlay?: boolean }) {
  const Icon = open ? Globe : LockKeyhole
  return (
    <Badge variant={open ? 'default' : 'secondary'} className={overlay ? 'absolute top-1.5 left-1.5' : undefined}>
      <Icon data-icon="inline-start" />
      {open ? '公开' : '私密'}
    </Badge>
  )
}

export function VisibilityFilter({ value, change }: { value?: Visibility; change: (v?: Visibility) => void }) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      aria-label="文件可见性"
      value={value ?? 'all'}
      onValueChange={next => {
        if (next === 'all') change()
        else if (next === 'private' || next === 'public') change(next)
      }}
    >
      <ToggleGroupItem value="all">全部</ToggleGroupItem>
      <ToggleGroupItem value="private">
        <LockKeyhole data-icon="inline-start" />
        私密
      </ToggleGroupItem>
      <ToggleGroupItem value="public">
        <Globe data-icon="inline-start" />
        公开
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

export function FilterSelect({
  label,
  theme,
  value = 'all',
  options,
  change,
}: {
  label: string
  theme: Theme
  value?: string
  options: Record<string, string>
  change: (v: string | undefined) => void
}) {
  return (
    <Select value={value} onValueChange={v => change(v === 'all' ? undefined : v)}>
      <SelectTrigger aria-label={label} className="min-w-0 max-w-full">
        <SelectValue>
          <span className="truncate">{options[value]}</span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent data-ui-theme={theme} position="popper" align="end" className="max-w-[90vw]">
        <SelectGroup>
          {Object.entries(options).map(([id, name]) => (
            <SelectItem key={id} value={id}>
              <span className="wrap-anywhere">{name}</span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

export function useDialogFocus() {
  const trigger = useRef<HTMLButtonElement>(null)
  return {
    trigger,
    onDialogClose(event: Event) {
      event.preventDefault()
      trigger.current?.focus()
    },
  }
}

export function useMenuFocus(dialogOpen: boolean) {
  return {
    ...useDialogFocus(),
    onMenuClose(event: Event) {
      if (dialogOpen) event.preventDefault()
    },
  }
}

export function Modal({
  title,
  close,
  children,
  wide = false,
  description,
  theme = 'site',
  onCloseAutoFocus,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
  description?: string
  theme?: Theme
  onCloseAutoFocus?: ComponentProps<typeof DialogContent>['onCloseAutoFocus']
}) {
  return (
    <Dialog open onOpenChange={v => !v && close()}>
      <DialogContent
        data-ui-theme={theme}
        data-wide={wide}
        onCloseAutoFocus={onCloseAutoFocus}
        className="max-h-[92dvh] grid-cols-1 overflow-y-auto sm:max-w-xl sm:data-[wide=true]:max-w-3xl"
        {...(!description && { 'aria-describedby': undefined })}
      >
        <DialogHeader>
          <DialogTitle className="pr-5 wrap-anywhere">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}
export type Decision = {
  title: string
  text: string
  accept: string
  run: () => Promise<void> | void
  cancel?: () => void
  danger?: boolean
}
type ConfirmProps = {
  decision: Decision
  close: () => void
  theme?: Theme
  onCloseAutoFocus?: ComponentProps<typeof AlertDialogContent>['onCloseAutoFocus']
}
export function Confirm({ decision, close, theme = 'site', onCloseAutoFocus }: ConfirmProps) {
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  async function run() {
    setBusy(true)
    fail('')
    try {
      await decision.run()
      close()
    } catch (e) {
      fail(message(e))
      setBusy(false)
    }
  }
  return (
    <AlertDialog
      open
      onOpenChange={open => {
        if (!open && !busy) {
          decision.cancel?.()
          close()
        }
      }}
    >
      <AlertDialogContent
        data-ui-theme={theme}
        className="max-h-[92dvh] grid-cols-1 overflow-y-auto"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{decision.title}</AlertDialogTitle>
          <AlertDialogDescription className="break-all">{decision.text}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <MediaErrorAlert error={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            variant={decision.danger ? 'destructive' : 'default'}
            onClick={e => {
              e.preventDefault()
              void run()
            }}
          >
            {busy && <Spinner data-icon="inline-start" />}
            {decision.accept}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
export function MediaErrorAlert({ error, retry }: { error: string; retry?: () => void }) {
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertDescription>
        {error}
        {retry && (
          <Button variant="outline" size="sm" onClick={retry}>
            <RefreshCw data-icon="inline-start" />
            重试
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

function playbackTime(seconds: number) {
  const total = Math.floor(seconds)
  const clock = [Math.floor(total / 60) % 60, total % 60]
  if (total >= 3600) clock.unshift(Math.floor(total / 3600))
  return clock.map(n => String(n).padStart(2, '0')).join(':')
}

export function Specs({ file, panel = false, duration }: { file: MediaFile; panel?: boolean; duration?: number }) {
  const rows: [string, string, typeof FileType2][] = [
    ['文件格式', file.mediaType.split('/')[1].toUpperCase(), FileType2],
  ]
  if (file.width) rows.push(['图片尺寸', `${file.width} × ${file.height}`, Scan])
  if (panel && video(file.mediaType))
    rows.push(['视频时长', duration === undefined ? '—' : playbackTime(duration), Clock3])
  rows.push(['文件大小', bytes(file.size), HardDrive], ['上传时间', date(file.createdAt), CalendarDays])
  return (
    <dl className={panel ? 'grid grid-cols-2 gap-y-5 md:grid-cols-[1fr_1.2fr_1fr_1.4fr]' : 'grid gap-3'}>
      {rows.map(([key, text, Icon]) => (
        <div
          key={key}
          className={
            panel
              ? 'grid min-w-0 content-start gap-1.5 pr-1.5 text-sm even:border-l even:pl-4 sm:text-[15px] md:not-first:border-l md:not-first:pl-7'
              : 'flex flex-wrap justify-between gap-2 text-sm'
          }
        >
          <dt className={panel ? 'flex items-center gap-1.5 text-xs text-muted-foreground' : 'text-muted-foreground'}>
            {panel && <Icon className="size-3.5" strokeWidth={1.75} />}
            {key}
          </dt>
          <dd className="font-medium tabular-nums">{text}</dd>
        </div>
      ))}
    </dl>
  )
}
