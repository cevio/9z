'use client'
import { useEffect, useState, useRef } from 'react'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Empty, EmptyContent, EmptyHeader, EmptyTitle, EmptyDescription, EmptyMedia } from '@9z/ui-shared/empty'
import { FieldError } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@9z/ui-shared/item'
import { Progress } from '@9z/ui-shared/progress'
import { Spinner } from '@9z/ui-shared/spinner'
import { Badge } from '@9z/ui-shared/badge'
import CloudUpload from 'lucide-react/icons/cloud-upload'
import ArrowLeft from 'lucide-react/icons/arrow-left'
import LockKeyhole from 'lucide-react/icons/lock-keyhole'
import Pause from 'lucide-react/icons/pause'
import Play from 'lucide-react/icons/play'
import Plus from 'lucide-react/icons/plus'
import Trash2 from 'lucide-react/icons/trash-2'
import Check from 'lucide-react/icons/check'
import FileImage from 'lucide-react/icons/file-image'
import FileVideo from 'lucide-react/icons/file-video'
import { viewPath } from '../protocol/routes.js'
import { expiry, extensions, video } from '../protocol/media.js'
import type { Task } from '../protocol/views.js'
import { Confirm, type Decision, bytes } from './controls.js'
import { finished, type Job, prepare, transfer } from './transfer.js'
import { message, RequestError } from './request.js'
import { useMediaSession } from './session.js'

const accept = Object.keys(extensions).join(',')
export function UploadPage({ initial, owner }: { initial: Task[]; owner: string }) {
  const { request, run, verify } = useMediaSession()
  const [jobs, setJobs] = useState<Job[]>(() =>
    initial.map(task => ({ key: task.id, task, offset: task.offset, progress: 0, state: '等待重选' })),
  )
  const [drag, over] = useState(false)
  const [decision, ask] = useState<Decision>()
  const [now, tick] = useState<number>()
  const [pausing, pause] = useState('')
  const browse = useRef<HTMLInputElement>(null)
  const recover = useRef<HTMLInputElement>(null)
  const replace = useRef<Job>(null)
  const work = useRef<{
    controller: AbortController
    key: string
    task?: Task
    paused: boolean
    done: Promise<void>
  } | null>(null)
  const started = useRef(false)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000)
    const abort = () => work.current?.controller.abort()
    return () => {
      clearInterval(timer)
      abort()
    }
  }, [])
  useEffect(() => {
    if (decision || work.current) return
    const job = jobs.find(j => j.state === '等待中')
    if (!job) {
      if (started.current && jobs.length && jobs.every(finished)) {
        started.current = false
        location.assign(viewPath('library'))
      }
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const running = { controller, key: job.key, task: job.task, paused: false, done: Promise.resolve() }
    const update = (fields: Partial<Job>) => {
      if (signal.aborted) return
      if ('task' in fields) running.task = fields.task
      setJobs(list =>
        list
          .filter(
            other => !fields.task || other.key === job.key || other.task?.id !== fields.task.id || finished(other),
          )
          .map(other => (other.key === job.key ? { ...other, ...fields } : other)),
      )
    }
    work.current = running
    started.current = true
    running.done = run(active => transfer(job, owner, active, () => running.paused, update), signal)
      .then(() => {
        if (running.paused && !signal.aborted)
          setJobs(list => list.map(j => (j.key === job.key && !finished(j) ? { ...j, state: '已暂停' } : j)))
      })
      .catch(async e => {
        if (signal.aborted) return
        if (e instanceof RequestError && (e.status === 404 || e.status === 409)) await verify()
        if (signal.aborted) return
        const missing = e instanceof RequestError && e.status === 404
        update({
          state: '上传失败',
          error: missing ? '断点已失效，重新选择文件从头上传' : message(e),
          ...(missing ? { task: undefined, offset: 0, hash: undefined, needsFile: true } : {}),
        })
      })
      .finally(() => {
        if (!signal.aborted) {
          work.current = null
          pause('')
          setJobs(list => [...list])
        }
      })
  }, [jobs, decision, owner, run, verify])
  function add(list: FileList | null) {
    if (!list?.length) return
    const added = Array.from(list, f => prepare(f))
    setJobs(prev => [...prev, ...added])
  }
  function resume(job: Job) {
    if (!job.file || job.needsFile) {
      replace.current = job
      recover.current?.click()
      return
    }
    setJobs(prev => prev.map(j => (j === job ? { ...j, state: '等待中', error: undefined } : j)))
  }
  function remove(job: Job) {
    const drop = () => setJobs(prev => prev.filter(j => j.key !== job.key))
    const running = work.current
    if (!job.task && running?.key !== job.key) {
      drop()
      return
    }
    const pauseForRemoval = running?.key === job.key && !running.paused
    if (pauseForRemoval) {
      running.paused = true
      pause(job.key)
    }
    ask({
      title: '移除未完成的上传？',
      text: '服务器已收到的分片也将清除，之后需要重新上传。',
      accept: '移除任务',
      danger: true,
      cancel: () => {
        if (!pauseForRemoval) return
        running.paused = false
        pause('')
        setJobs(list => list.map(j => (j.key === job.key && j.state === '已暂停' ? { ...j, state: '等待中' } : j)))
      },
      run: async () => {
        if (running?.key === job.key) await running.done
        const task = running?.key === job.key ? running.task : job.task
        if (task?.status === 'uploading') {
          try {
            await request('uploads/delete', { id: task.id })
          } catch (e) {
            if (!(e instanceof RequestError && e.status === 404)) throw e
          }
        }
        drop()
      },
    })
  }
  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6 flex items-center gap-3">
        <ButtonLink variant="outline" size="icon" aria-label="返回媒体库" href={viewPath('library')}>
          <ArrowLeft />
        </ButtonLink>
        <h1 className="text-2xl font-semibold">上传媒体</h1>
        <Badge className="ml-auto" variant="secondary">
          <LockKeyhole data-icon="inline-start" />
          默认私密
        </Badge>
      </div>
      <Empty
        aria-label="添加上传文件"
        data-dragging={drag}
        className="border data-[dragging=true]:border-ring data-[dragging=true]:bg-accent"
        onDragOver={e => {
          e.preventDefault()
          over(true)
        }}
        onDragLeave={e => {
          if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) over(false)
        }}
        onDrop={e => {
          e.preventDefault()
          over(false)
          add(e.dataTransfer.files)
        }}
      >
        <EmptyHeader className="max-w-lg">
          <EmptyMedia variant="icon">
            <CloudUpload />
          </EmptyMedia>
          <EmptyTitle>
            <h2>{drag ? '松开即可添加' : '拖入图片或视频'}</h2>
          </EmptyTitle>
          <EmptyDescription>
            JPG、PNG、WebP、GIF、AVIF、MP4、MOV · 可多选，单个文件最大 1 TiB
            <br />
            新文件仅本人和超级管理员可查看。需要外链时，点击预览下方的「私密」，选择「设为公开」。
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => browse.current?.click()}>
            <Plus data-icon="inline-start" />
            选择文件
          </Button>
          <Input
            ref={browse}
            hidden
            type="file"
            multiple
            accept={accept}
            aria-label="选择上传文件"
            onChange={e => {
              add(e.target.files)
              e.target.value = ''
            }}
          />
          <Input
            ref={recover}
            hidden
            type="file"
            accept={accept}
            aria-label="重选原件"
            onChange={e => {
              const original = replace.current
              const file = e.target.files?.[0]
              if (original && file) {
                const next = prepare(file, original.task)
                setJobs(prev => prev.map(j => (j.key === original.key ? next : j)))
              }
              replace.current = null
              e.target.value = ''
            }}
          />
        </EmptyContent>
      </Empty>
      <div className="mt-8 mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          上传队列 <Badge variant="secondary">{jobs.length}</Badge>
        </h2>
        <p className="text-xs text-muted-foreground">未完成的上传在最后一次确认进度后保留 10 分钟</p>
      </div>
      {!jobs.length ? (
        <Empty className="border">
          <EmptyDescription>还没有上传任务</EmptyDescription>
        </Empty>
      ) : (
        <ItemGroup aria-label="上传队列" className="gap-3">
          {jobs.map(job => {
            const source = job.file ?? job.task
            if (!source) return null
            const filename = 'name' in source ? source.name : source.filename
            const Icon = video('type' in source ? source.type : source.mediaType) ? FileVideo : FileImage
            const working = work.current?.key === job.key
            const percent =
              job.state === '正在计算摘要'
                ? job.progress
                : Math.min(100, Math.floor((job.offset / (source.size || 1)) * 100))
            const expired = !!now && job.task && now - Date.parse(job.task.updatedAt) > expiry
            return (
              <Item asChild variant="outline" key={job.key}>
                <li>
                  <ItemMedia variant="icon">
                    <Icon />
                  </ItemMedia>
                  <ItemContent className="min-w-0 gap-2">
                    <ItemTitle className="max-w-full wrap-anywhere">{filename}</ItemTitle>
                    <ItemDescription>
                      {job.state} · {percent}%　已确认 {bytes(job.task?.offset ?? 0)} / {bytes(source.size)}
                    </ItemDescription>
                    <Progress aria-label={filename} value={percent} />
                    <FieldError>{job.error}</FieldError>
                    {expired && !finished(job) && !working && (
                      <ItemDescription>断点可能已过期，继续前会重新核对。</ItemDescription>
                    )}
                  </ItemContent>
                  <ItemActions className="flex-wrap max-sm:basis-full max-sm:justify-end">
                    {finished(job) ? (
                      <Badge variant="secondary">
                        <Check aria-label="已完成" />
                      </Badge>
                    ) : (
                      <>
                        {working ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!!pausing || job.state === '正在核对'}
                            onClick={() => {
                              if (work.current) {
                                work.current.paused = true
                                pause(job.key)
                              }
                            }}
                          >
                            {pausing ? <Spinner data-icon="inline-start" /> : <Pause data-icon="inline-start" />}
                            {pausing ? '暂停中' : '暂停'}
                          </Button>
                        ) : (
                          job.state !== '等待中' && (
                            <Button size="sm" variant="outline" onClick={() => resume(job)}>
                              <Play data-icon="inline-start" />
                              {!job.file || job.needsFile ? '重选原件' : job.state === '已暂停' ? '继续' : '重试'}
                            </Button>
                          )
                        )}
                        {job.file && !job.needsFile && !working && job.state !== '等待中' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              replace.current = job
                              recover.current?.click()
                            }}
                          >
                            重选原件
                          </Button>
                        )}
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label="移除任务"
                          disabled={job.state === '正在核对'}
                          onClick={() => remove(job)}
                        >
                          <Trash2 />
                        </Button>
                      </>
                    )}
                  </ItemActions>
                </li>
              </Item>
            )
          })}
        </ItemGroup>
      )}
      {decision && <Confirm decision={decision} close={() => ask(undefined)} />}
    </div>
  )
}
