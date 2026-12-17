'use client'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@9z/ui-shared/button'
import { ButtonGroup } from '@9z/ui-shared/button-group'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogHeader,
} from '@9z/ui-shared/dialog'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@9z/ui-shared/empty'
import { Spinner } from '@9z/ui-shared/spinner'
import Maximize2 from 'lucide-react/icons/maximize-2'
import ChevronLeft from 'lucide-react/icons/chevron-left'
import ChevronRight from 'lucide-react/icons/chevron-right'
import ZoomIn from 'lucide-react/icons/zoom-in'
import ZoomOut from 'lucide-react/icons/zoom-out'
import RotateCcw from 'lucide-react/icons/rotate-ccw'
import Film from 'lucide-react/icons/film'
import RefreshCw from 'lucide-react/icons/refresh-cw'
import { states, video } from '../protocol/media.js'
import type { MediaFile } from '../protocol/views.js'
import { DownloadFile, FilePreview, VisibilityLabel, imageUrl, MediaErrorAlert } from './controls.js'
import { message, RequestError } from './request.js'
import { useMediaSession } from './session.js'

export function useKeys(step: (n: number) => void, enabled: boolean, preview = false) {
  useEffect(() => {
    function press(e: KeyboardEvent) {
      if (
        !enabled ||
        e.defaultPrevented ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        (e.target instanceof Element &&
          e.target.closest(
            'textarea,input,video,select,[contenteditable],[role=slider],[role=combobox],[role=radio]',
          )) ||
        document.querySelector('[role=alertdialog],[role=menu],[role=listbox]') ||
        (!preview && document.querySelector('[role=dialog]'))
      )
        return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        step(e.key === 'ArrowLeft' ? -1 : 1)
      }
    }
    document.addEventListener('keydown', press)
    return () => document.removeEventListener('keydown', press)
  })
}
export function Preview({
  files,
  file,
  select,
  close,
}: {
  files: MediaFile[]
  file: MediaFile
  select: (file: MediaFile) => void
  close: () => void
}) {
  const photos = files.filter(f => !video(f.mediaType))
  const i = photos.indexOf(file)
  const [zoom, scale] = useState(1)
  const [shift, pan] = useState([0, 0])
  const [broken, fail] = useState(false)
  const drag = useRef<number[]>(null)
  function reset(n = 1) {
    scale(n)
    pan([0, 0])
    fail(false)
  }
  function move(n: number) {
    const next = photos[i + n]
    if (next) {
      reset()
      select(next)
    }
  }
  useKeys(move, true, true)
  return (
    <Dialog open onOpenChange={v => !v && close()}>
      <DialogContent
        data-ui-theme="site"
        showCloseButton={false}
        className="h-[96dvh] max-w-[98vw] grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-1 overflow-hidden p-2 sm:max-w-[98vw] sm:p-4"
      >
        <DialogHeader className="min-w-0 flex-row items-center gap-3 px-1">
          <DialogTitle className="min-w-0 flex-1 truncate">{file.filename}</DialogTitle>
          <VisibilityLabel open={!!file.shareId} />
          <DialogDescription>
            {i + 1} / {photos.length}
          </DialogDescription>
          <DialogClose asChild>
            <Button variant="ghost" aria-label="关闭预览">
              关闭
            </Button>
          </DialogClose>
        </DialogHeader>
        <div className="relative grid min-h-0 min-w-0 place-items-center overflow-hidden">
          {broken ? (
            <MediaErrorAlert error="图片加载失败" retry={() => reset()} />
          ) : (
            <img
              key={file.id}
              data-zoomed={zoom > 1}
              fetchPriority="high"
              decoding="async"
              className="absolute size-full cursor-zoom-in touch-none object-contain select-none data-[zoomed=true]:cursor-grab data-[zoomed=true]:active:cursor-grabbing"
              draggable={false}
              src={imageUrl(file.id, file.mediaType)}
              alt={file.filename}
              onError={() => fail(true)}
              style={{ transform: `translate(${shift[0]}px,${shift[1]}px) scale(${zoom})` }}
              onDoubleClick={() => reset(zoom > 1 ? 1 : 2)}
              onPointerDown={e => {
                e.currentTarget.setPointerCapture(e.pointerId)
                drag.current = [e.clientX, e.clientY, ...shift]
              }}
              onPointerMove={e => {
                if (!drag.current || zoom === 1) return
                const [x, y, u, v] = drag.current
                const bound = (p: number, l: number) => Math.max(-l, Math.min(l, p))
                pan([
                  bound(u + e.clientX - x, (innerWidth * (zoom - 1)) / 2),
                  bound(v + e.clientY - y, (innerHeight * (zoom - 1)) / 2),
                ])
              }}
              onPointerCancel={() => {
                drag.current = null
              }}
              onPointerUp={e => {
                const a = drag.current
                drag.current = null
                if (!a || zoom !== 1) return
                const dx = e.clientX - a[0]
                if (Math.abs(dx) > 45 && Math.abs(e.clientY - a[1]) < Math.abs(dx)) move(dx > 0 ? -1 : 1)
              }}
            />
          )}
          {photos.length > 1 && (
            <>
              <Button
                className="absolute left-1"
                variant="secondary"
                size="icon"
                aria-label="上一张"
                disabled={!i}
                onClick={() => move(-1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                className="absolute right-1"
                variant="secondary"
                size="icon"
                aria-label="下一张"
                disabled={i === photos.length - 1}
                onClick={() => move(1)}
              >
                <ChevronRight />
              </Button>
            </>
          )}
        </div>
        <DialogFooter className="flex-row flex-wrap items-center justify-center py-1 sm:justify-center">
          <ButtonGroup aria-label="缩放图片">
            <Button
              variant="outline"
              size="icon"
              aria-label="缩小"
              disabled={zoom === 1}
              onClick={() => reset(zoom - 0.5)}
            >
              <ZoomOut />
            </Button>
            <Button variant="outline" onClick={() => reset()}>
              {zoom * 100}%
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="放大"
              disabled={zoom >= 4}
              onClick={() => scale(zoom + 0.5)}
            >
              <ZoomIn />
            </Button>
            <Button size="icon" variant="outline" aria-label="恢复原始大小" onClick={() => reset()}>
              <RotateCcw />
            </Button>
          </ButtonGroup>
          <DownloadFile file={file} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
type Conversion = MediaFile['conversion']
const hints: Partial<Record<Conversion['status'], string>> = {
  pending: '正在等待转换。',
  processing: '正在准备播放副本，原件仍可下载。',
  cancelling: '正在停止转换并清理临时文件。',
  cancelled: '已保留原件。需要播放时可以重新转换。',
  failed: '没有生成播放副本。可以重试或下载原件。',
}
function Player({ file }: { file: MediaFile }) {
  const { request } = useMediaSession()
  const [state, setState] = useState(file.conversion)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [posterFailed, hide] = useState(false)
  const [refresh, tick] = useState(0)
  const { id } = file
  useEffect(() => {
    if (busy) return
    const c = new AbortController()
    const interval = !state.available || ['ready', 'cancelled'].includes(state.status) ? 30000 : 5000
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      const signal = AbortSignal.any([c.signal, AbortSignal.timeout(15000)])
      try {
        const next = await request<Conversion>('items/conversion', { id }, signal)
        if (!signal.aborted) {
          setState(next)
          fail('')
        }
      } catch (e) {
        if (!c.signal.aborted) fail(message(e))
        if (e instanceof RequestError && [401, 403, 404].includes(e.status)) return
      }
      if (!c.signal.aborted) timer = setTimeout(poll, interval)
    }
    timer = setTimeout(poll, refresh ? 0 : interval)
    return () => {
      c.abort()
      clearTimeout(timer)
    }
  }, [busy, state.available, state.status, id, refresh, request])
  async function change(retry: boolean) {
    wait(true)
    fail('')
    try {
      setState(await request<Conversion>(retry ? 'items/retry' : 'items/cancel', { id }))
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  const retry = () => {
    fail('')
    tick(n => n + 1)
  }
  const offline = !state.available && state.status !== 'ready'
  return (
    <div className="flex size-full flex-col items-center justify-center gap-3 text-center">
      {state.status === 'ready' ? (
        <FilePreview
          file={file}
          className="min-h-0 size-full bg-black object-contain"
          showPoster={!posterFailed}
          recheck={retry}
        />
      ) : (
        <Empty className="w-full gap-3 overflow-auto p-3 md:p-4">
          <EmptyHeader>
            {posterFailed ? (
              <EmptyMedia variant="icon">
                <Film />
              </EmptyMedia>
            ) : (
              <EmptyMedia>
                <img
                  src={imageUrl(id, file.mediaType)}
                  fetchPriority="high"
                  decoding="async"
                  alt=""
                  className="max-h-[min(15dvh,28vw,9rem)] max-w-full rounded-lg"
                  onError={() => hide(true)}
                />
              </EmptyMedia>
            )}
            <EmptyTitle>{states[state.status]}</EmptyTitle>
            <EmptyDescription>{offline ? '转换服务暂时不可用，原件仍可下载。' : hints[state.status]}</EmptyDescription>
          </EmptyHeader>
          {file.owned && (
            <EmptyContent>
              {['pending', 'processing'].includes(state.status) ? (
                <Button variant="outline" disabled={busy} onClick={() => change(false)}>
                  {busy && <Spinner data-icon="inline-start" />}
                  取消转换
                </Button>
              ) : (
                ['failed', 'cancelled'].includes(state.status) && (
                  <Button disabled={busy || offline} onClick={() => change(true)}>
                    {busy ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
                    重新转换
                  </Button>
                )
              )}
            </EmptyContent>
          )}
        </Empty>
      )}
      {error && <MediaErrorAlert error={error} retry={retry} />}
    </div>
  )
}
export function Stage({ file, preview }: { file: MediaFile; preview: () => void }) {
  if (video(file.mediaType)) return <Player file={file} />
  return (
    <div className="relative flex size-full items-center p-3">
      <FilePreview file={file} className="absolute inset-0 size-full object-cover">
        <Button
          variant="secondary"
          size="icon-lg"
          aria-label={`放大预览 ${file.filename}`}
          className="z-10 ml-auto cursor-zoom-in self-end after:absolute after:inset-0"
          onClick={preview}
        >
          <Maximize2 />
        </Button>
      </FilePreview>
    </div>
  )
}
