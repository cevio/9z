import { createReadStream } from 'node:fs'
import { open, stat, rm, rename } from 'node:fs/promises'
import { dirname, join, extname } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import sharp from 'sharp'
import { extensions, type Format } from '../protocol/media.js'

export function staging(root: string, id: string) {
  return join(root, '.staging', `${id}.part`)
}
export function destination(id: string, created: Date, type: Format) {
  return `${created.toISOString().slice(0, 10).replaceAll('-', '/')}/${id}.${extensions[type]}`
}
export const poster = (path: string) => `${path.slice(0, -extname(path).length)}.poster.webp`
export const playback = (path: string) => `${path.slice(0, -extname(path).length)}.playback.mp4`
export async function syncFolder(path: string) {
  const dir = await open(dirname(path), 'r')
  try {
    await dir.sync()
  } finally {
    await dir.close()
  }
}
export async function remove(path: string) {
  await rm(path, { force: true })
  await syncFolder(path)
}
export async function sizeOf(path: string) {
  const file = await stat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  return file?.isFile() ? file.size : undefined
}
export async function imageDimensions(path: string, type: Format) {
  const image = sharp(path, { animated: true, failOn: 'error' })
  const meta = await image.metadata().catch(() => null)
  if (!meta?.width || !meta.height) return
  if (type === 'image/avif' ? meta.format !== 'heif' || meta.compression !== 'av1' : meta.format !== type.slice(6))
    return
  // Metadata only reads the header. Decode every frame without replacing the original bytes.
  if (!(await image.stats().catch(() => null))) return
  return { width: meta.width, height: meta.pageHeight ?? meta.height }
}
const blockSize = 128 * 1024
export async function* fileBytes(path: string, signal?: AbortSignal, start = 0, length?: number) {
  if (length === 0) return
  const source = createReadStream(path, {
    signal,
    start,
    end: length === undefined ? undefined : start + length - 1,
    highWaterMark: Math.min(length ?? blockSize, blockSize),
  })
  for await (const chunk of source) yield chunk as Buffer
}
export async function digest(path: string, signal?: AbortSignal) {
  const hash = createHash('sha256')
  for await (const chunk of fileBytes(path, signal)) hash.update(chunk)
  return hash.digest('hex')
}
function ffmpeg(args: string[], signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      'ffmpeg',
      ['-nostdin', '-hide_banner', ...args],
      { signal, killSignal: 'SIGKILL', maxBuffer: 256 * 1024 },
      (error, stdout) => {
        const finish = () => (error ? reject(error) : resolve(stdout))
        if (child.pid && child.exitCode === null && child.signalCode === null) child.once('close', finish)
        else finish()
      },
    )
  })
}
export async function probe() {
  const list = await ffmpeg(['-encoders'], AbortSignal.timeout(5000)).catch(() => '')
  return { poster: /\blibwebp\b/u.test(list), available: /\blibx264\b/u.test(list) && /\baac\b/u.test(list) }
}
export async function generate(path: string, preview: boolean, signal: AbortSignal) {
  const dest = preview ? poster(path) : playback(path)
  const tmp = `${dest}.${randomUUID()}${extname(dest)}`
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(preview ? 30000 : 7200000)])
  const args = preview
    ? [
        '-frames:v',
        '1',
        '-vf',
        "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
        '-c:v',
        'libwebp',
        '-quality',
        '82',
      ]
    : [
        '-map',
        '0:a:0?',
        '-vf',
        "scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=30",
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        // Limit how far a seek has to decode from the preceding keyframe at 30 fps.
        '-g',
        '60',
        '-crf',
        '23',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
      ]
  await (await open(tmp, 'wx', 0o600)).close()
  try {
    await ffmpeg(['-loglevel', 'error', '-y', '-f', 'mov', '-i', path, '-map', '0:V:0', ...args, tmp], timeout)
    const file = await open(tmp, 'r+')
    try {
      await file.sync()
    } finally {
      await file.close()
    }
    timeout.throwIfAborted()
    await rename(tmp, dest)
    await syncFolder(dest)
  } finally {
    await rm(tmp, { force: true })
  }
}
