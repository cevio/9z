import { randomUUID, createHash } from 'node:crypto'
import { open, rename, mkdir } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { IsNull, type EntityManager } from 'typeorm'
import { z } from 'zod'
import { Item, Upload, type UploadRow, type ItemRow } from '../entities/media.js'
import { extensions, video, maxChunkSize, maxFileSize, validFilename, type Format } from '../protocol/media.js'
import {
  destination,
  digest,
  generate,
  imageDimensions,
  poster,
  remove,
  sizeOf,
  staging,
  syncFolder,
} from '../services/files.js'
import {
  privateItem,
  type Access,
  operation,
  lockWrite,
  requireAccess,
  originalPath,
  type Actor,
  uuid,
  idInput,
  empty,
  conflict,
  required,
  MediaError,
} from './access.js'
import { detail } from './library.js'

const hash = z.string().regex(/^[0-9a-f]{64}$/u)
const createInput = z.strictObject({
  expectedUserId: uuid,
  filename: z.string().refine(validFilename),
  size: z.int().positive().max(maxFileSize),
  mediaType: z.enum(Object.keys(extensions) as [Format, ...Format[]]),
  contentSha256: hash,
})
export function uploadInfo({ id, filename, size, mediaType, sha256, offset, status, mediaId, updatedAt }: UploadRow) {
  return {
    id,
    filename,
    size,
    mediaType,
    contentSha256: sha256,
    offset,
    status,
    mediaId,
    updatedAt: updatedAt.toISOString(),
  }
}
async function create({ actor, db, storage }: Access, input: z.output<typeof createInput>) {
  const owner = actor.userId
  const { expectedUserId, contentSha256: sha256, ...file } = input
  if (expectedUserId !== owner) throw new MediaError(409, '登录账号已更换，请刷新页面')
  const id = randomUUID()
  const path = staging(storage.root, id)
  let started = false
  try {
    return await db.transaction(async tx => {
      await lockWrite(tx, actor)
      const existing = await tx.findOne(Item, {
        where: { owner, sha256, deleted: IsNull() },
        order: { createdAt: 'ASC', id: 'ASC' },
      })
      const previous = await tx.findOneBy(
        Upload,
        existing ? { owner, mediaId: existing.id, status: 'ready' } : { owner, active: sha256 },
      )
      if ((existing && existing.size !== file.size) || (previous && previous.size !== file.size)) throw conflict()
      if (existing) await originalPath(storage.root, existing, 'reuse')
      if (previous) return uploadInfo(previous)
      const now = new Date()
      if (!existing) {
        await (await open(path, 'wx', 0o600)).close()
        started = true
        await syncFolder(path)
      }
      const row: UploadRow = {
        id,
        owner,
        ...file,
        filename: existing?.filename ?? file.filename,
        mediaType: existing?.mediaType ?? file.mediaType,
        sha256,
        active: existing ? null : sha256,
        offset: existing ? file.size : 0,
        status: existing ? 'ready' : 'uploading',
        mediaId: existing?.id ?? null,
        createdAt: now,
        updatedAt: now,
      }
      await tx.insert(Upload, row)
      return uploadInfo(row)
    })
  } catch (error) {
    if (started && !(await db.existsBy(Upload, { id, owner }))) await remove(path)
    throw error
  }
}
async function locked(tx: EntityManager, owner: string, id: string) {
  return required(await tx.findOne(Upload, { where: { id, owner }, lock: { mode: 'pessimistic_write' } }))
}
const chunk = idInput.extend({
  offset: z.int().nonnegative(),
  sha256: hash,
  bytes: z.instanceof(Uint8Array).refine(b => b.length > 0 && b.length <= maxChunkSize),
})
async function append({ actor, db, storage, signal }: Access, { id, offset, sha256, bytes }: z.output<typeof chunk>) {
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new MediaError(400, '分片校验失败')
  return db.transaction(async tx => {
    const row = await locked(tx, actor.userId, id)
    await lockWrite(tx, actor)
    const end = offset + bytes.length
    if (row.status !== 'uploading' || row.offset !== offset || end > row.size) throw conflict()
    const file = await open(staging(storage.root, id), 'r+')
    try {
      const { size } = await file.stat()
      if (size === end) {
        const tail = Buffer.allocUnsafe(bytes.length)
        const { bytesRead } = await file.read(tail, 0, bytes.length, offset)
        if (bytesRead !== bytes.length || !tail.equals(bytes)) throw conflict()
      } else if (size === offset) {
        for (let done = 0; done < bytes.length; ) {
          const { bytesWritten } = await file.write(bytes, done, bytes.length - done, offset + done)
          if (!bytesWritten) throw conflict()
          done += bytesWritten
        }
      } else throw conflict()
      await file.sync()
    } finally {
      await file.close()
    }
    signal?.throwIfAborted()
    row.offset = end
    row.updatedAt = new Date()
    await tx.update(Upload, { id }, { offset: end, updatedAt: row.updatedAt })
    return uploadInfo(row)
  })
}
const completion = idInput.extend({ sha256: hash })
function publishedItem(owner: string, id: string, sha256: string) {
  return { id, owner, sha256, deleted: IsNull() }
}
async function complete(access: Access, { id, sha256 }: z.output<typeof completion>) {
  const { actor, db, signal, storage } = access
  const owner = actor.userId
  const mediaId = await db.transaction(async tx => {
    const row = await locked(tx, owner, id)
    if (row.status === 'failed' || row.offset !== row.size || row.sha256 !== sha256) throw conflict()
    if (row.mediaId) return row.mediaId
    await lockWrite(tx, actor)
    const reserved = randomUUID()
    await tx.update(Upload, { id }, { mediaId: reserved })
    return reserved
  })
  await db.transaction(async tx => {
    const row = await locked(tx, owner, id)
    if (row.mediaId !== mediaId || row.sha256 !== sha256 || row.status === 'failed') throw conflict()
    const { size, filename, mediaType } = row
    const path = destination(mediaId, row.createdAt, mediaType)
    const final = join(storage.root, path)
    const tmp = staging(storage.root, id)
    if (row.status === 'uploading') {
      const moved = (await sizeOf(tmp)) === undefined
      const source = moved ? final : tmp
      if ((await sizeOf(source)) !== size || (await digest(source, signal)) !== sha256) throw conflict()
      const dimensions = video(mediaType) ? { width: null, height: null } : await imageDimensions(source, mediaType)
      if (!dimensions) throw new MediaError(400, '图片格式无效')
      await lockWrite(tx, actor)
      signal?.throwIfAborted()
      if (!moved) {
        await mkdir(dirname(final), { recursive: true, mode: 0o700 })
        await rename(tmp, final)
      }
      await syncFolder(final)
      await syncFolder(tmp)
      const now = new Date()
      const media: ItemRow = {
        id: mediaId,
        owner,
        filename,
        mediaType,
        size,
        path,
        sha256,
        createdAt: now,
        ...dimensions,
        changed: now,
        playback: video(mediaType) ? 'pending' : 'not-applicable',
        playbackHash: null,
        playbackSize: null,
        deleted: null,
        cleaned: null,
        ...privateItem,
      }
      await tx.insert(Item, media)
      await tx.update(
        Upload,
        { id, owner, mediaId, status: 'uploading' },
        { status: 'ready', active: null, updatedAt: now },
      )
    }
  })
  storage.wake()
  return db.transaction(async tx => {
    const row = required(
      await tx.findOne(Item, {
        where: publishedItem(owner, mediaId, sha256),
        lock: { mode: 'pessimistic_write' },
      }),
    )
    // A repeated completion can wait behind another writer and skip publication entirely.
    await requireAccess(tx, actor)
    const result = await detail({ ...access, db: tx }, row)
    const path = join(storage.root, row.path)
    if (video(row.mediaType) && storage.poster && !(await sizeOf(poster(path)))) {
      await generate(path, true, signal ?? storage.lifetime).catch(() => signal?.throwIfAborted())
    }
    return result
  })
}
export async function discard(
  db: EntityManager,
  root: string,
  id: string,
  target: Actor | { userId: string; cutoff: Date },
) {
  const owner = target.userId
  return db.transaction(async tx => {
    const row = await tx.findOne(Upload, { where: { owner, id }, lock: { mode: 'pessimistic_write' } })
    if ('cutoff' in target) {
      if (row?.status !== 'uploading' || row.updatedAt >= target.cutoff) return
    } else await lockWrite(tx, target)
    if (!row) throw new MediaError(404, '上传不存在')
    if (row.status !== 'uploading') throw conflict()
    if (row.mediaId) {
      const path = join(root, destination(row.mediaId, row.createdAt, row.mediaType))
      if ((await sizeOf(path)) !== undefined) await remove(path)
    }
    await remove(staging(root, id))
    await tx.delete(Upload, { id, owner })
    return uploadInfo(row)
  })
}
export const uploads = {
  create: operation(createInput, create),
  append: operation(chunk, append),
  complete: operation(completion, complete),
  readUpload: operation(idInput, async ({ actor, db, storage }, { id }) => {
    const row = required(await db.findOneBy(Upload, { id, owner: actor.userId }))
    if (row.status === 'ready') {
      const match = publishedItem(row.owner, required(row.mediaId), row.sha256)
      await originalPath(storage.root, required(await db.findOneBy(Item, match)))
    }
    return uploadInfo(row)
  }),
  uploads: operation(empty, async ({ actor, db }) =>
    (
      await db.find(Upload, {
        where: { owner: actor.userId, status: 'uploading' },
        order: { updatedAt: 'DESC', id: 'DESC' },
        take: 100,
      })
    ).map(uploadInfo),
  ),
  discard: operation(idInput, ({ db, storage, actor }, { id }) => discard(db, storage.root, id, actor)),
}
