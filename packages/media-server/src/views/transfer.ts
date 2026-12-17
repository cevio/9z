import { sha256 } from '@noble/hashes/sha2.js'
import { apiPath } from '../protocol/routes.js'
import { chunkSize, extensions, maxFileSize, validFilename, maxFilenameLength } from '../protocol/media.js'
import type { Task, MediaFile } from '../protocol/views.js'
import { request, RequestError } from './request.js'

export type Job = {
  key: string
  file?: File
  task?: Task
  hash?: string
  offset: number
  progress: number
  state: '等待中' | '正在计算摘要' | '上传中' | '正在核对' | '已暂停' | '等待重选' | '已完成' | '已复用' | '上传失败'
  error?: string
  needsFile?: boolean
}
export const finished = (j: Job) => j.state === '已完成' || j.state === '已复用'
export function prepare(file: File, task?: Task): Job {
  const error = !file.size
    ? '文件不能为空'
    : file.size > maxFileSize
      ? '单文件不得超过 1 TiB'
      : !Object.hasOwn(extensions, file.type)
        ? '暂不支持此格式'
        : !validFilename(file.name)
          ? `文件名应为 1 至 ${maxFilenameLength} 个字符，不含路径分隔符或控制字符`
          : task && task.size !== file.size
            ? '文件大小不符，请重选原件'
            : undefined
  return {
    key: crypto.randomUUID(),
    file: error && task ? undefined : file,
    task,
    offset: task?.offset ?? 0,
    progress: 0,
    needsFile: !!error,
    state: error ? '上传失败' : '等待中',
    error,
  }
}
const hexadecimal = (input: Uint8Array) => Array.from(input, b => b.toString(16).padStart(2, '0')).join('')
async function hashFile(file: File, signal: AbortSignal, paused: () => boolean, report: (percent: number) => void) {
  const hash = sha256.create()
  const block = 4 * 1024 * 1024
  for (let start = 0; start < file.size; start += block) {
    signal.throwIfAborted()
    if (paused()) return
    const data = await file.slice(start, start + block).arrayBuffer()
    signal.throwIfAborted()
    hash.update(new Uint8Array(data))
    report(Math.round((100 * (start + data.byteLength)) / file.size))
  }
  return hexadecimal(hash.digest())
}
function append(task: Task, piece: Blob, hash: string, signal: AbortSignal, report: (value: number) => void) {
  const form = new FormData()
  form.append('id', task.id)
  form.append('offset', String(task.offset))
  form.append('sha256', hash)
  form.append('file', piece, 'part')
  return new Promise<Task>((resolve, reject) => {
    signal.throwIfAborted()
    const xhr = new XMLHttpRequest()
    const cancel = () => xhr.abort()
    signal.addEventListener('abort', cancel, { once: true })
    xhr.open('POST', apiPath('uploads/chunk'))
    xhr.responseType = 'json'
    xhr.upload.onprogress = e => {
      if (e.lengthComputable) report(task.offset + Math.floor((piece.size * e.loaded) / e.total))
    }
    xhr.onload = () => {
      if (xhr.status === 200 && xhr.response?.data) resolve(xhr.response.data)
      else reject(new RequestError(xhr.status, xhr.response?.error ?? '分片未确认，请重试'))
    }
    xhr.onerror = () => reject(new RequestError(0, '网络中断，可从已确认的位置继续'))
    xhr.onabort = () => reject(signal.reason)
    xhr.onloadend = () => signal.removeEventListener('abort', cancel)
    xhr.send(form)
  })
}
export async function transfer(
  job: Job,
  expectedUserId: string,
  signal: AbortSignal,
  paused: () => boolean,
  update: (values: Partial<Job>) => void,
) {
  const file = job.file
  if (!file) return
  update({ state: '正在计算摘要', error: undefined, progress: 0 })
  const hash = job.hash ?? (await hashFile(file, signal, paused, progress => update({ progress })))
  if (!hash) return
  if (job.task && job.task.contentSha256 !== hash) {
    update({ file: undefined, needsFile: true, state: '上传失败', error: '完整摘要不符，请重新选择原文件' })
    return
  }
  update({ hash, progress: 100 })
  if (paused()) return
  let task = job.task
    ? await request<Task>('uploads/read', { id: job.task.id }, signal)
    : await request<Task>(
        'uploads/create',
        { expectedUserId, filename: file.name, mediaType: file.type, size: file.size, contentSha256: hash },
        signal,
      )
  signal.throwIfAborted()
  if (task.status === 'failed') {
    update({ task: undefined, state: '上传失败', needsFile: true, offset: 0, error: '任务已失败，请重新选择文件' })
    return
  }
  if (task.status === 'ready') {
    update({ task, offset: task.size, state: '已复用', file: undefined })
    return
  }
  update({ task, offset: task.offset, state: '上传中' })
  let limit = chunkSize
  while (task.offset < task.size) {
    signal.throwIfAborted()
    if (paused()) return
    const piece = file.slice(task.offset, task.offset + limit)
    const digest = hexadecimal(sha256(new Uint8Array(await piece.arrayBuffer())))
    if (paused()) return
    try {
      task = await append(task, piece, digest, signal, offset => update({ offset }))
    } catch (e) {
      if (e instanceof RequestError && e.status === 413) {
        if (limit <= 65536) throw new RequestError(413, '分片已降至 64 KiB，仍超过服务器限制')
        limit /= 2
        update({ offset: task.offset })
        continue
      }
      throw e
    }
    update({ task, offset: task.offset })
  }
  if (paused()) return
  update({ state: '正在核对' })
  const result = await request<MediaFile>('uploads/complete', { id: task.id, sha256: hash }, signal)
  update({ state: '已完成', file: undefined, task: { ...task, mediaId: result.id, status: 'ready' } })
}
