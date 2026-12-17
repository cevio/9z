import { join } from 'node:path'
import { IsNull, LessThan, Not, type EntityManager } from 'typeorm'
import { Item, type ItemRow } from '../entities/media.js'
import { video } from '../protocol/media.js'
import { digest, generate, playback, poster, remove, sizeOf } from '../services/files.js'
import { type Access, lockWrite, operation, idInput, item, conflict, MediaError } from './access.js'

type Storage = Access['storage']
const pending = { playback: 'pending', playbackSize: null, playbackHash: null } as const
export async function conversionState({ db, storage }: Pick<Access, 'db' | 'storage'>, row: ItemRow) {
  if (row.playback === 'ready' && (await sizeOf(playback(join(storage.root, row.path)))) !== row.playbackSize) {
    const changed = new Date()
    const update = await db.update(
      Item,
      { id: row.id, playback: 'ready', changed: row.changed, deleted: IsNull() },
      { ...pending, changed },
    )
    Object.assign(row, pending, { changed })
    if (update.affected) storage.wake()
  }
  return { status: row.playback, available: storage.available, updatedAt: row.changed.toISOString() }
}
async function stop(storage: Storage, id: string) {
  const worker = storage.workers.get(id)
  if (worker) {
    worker.controller.abort()
    await worker.done
  }
}
export async function cleanDeleted(db: EntityManager, storage: Storage, row: ItemRow) {
  const path = join(storage.root, row.path)
  try {
    await stop(storage, row.id)
    await remove(path)
    if (video(row.mediaType)) {
      await remove(poster(path))
      await remove(playback(path))
    }
    await db.update(Item, { id: row.id, deleted: Not(IsNull()) }, { cleaned: new Date() })
    return true
  } catch (error) {
    storage.report(error)
    return false
  }
}
async function modify(access: Access, id: string, retry: boolean) {
  const { storage, db } = access
  const row = await db.transaction(async tx => {
    await lockWrite(tx, access.actor)
    const r = await item({ ...access, db: tx }, id, true)
    if (!video(r.mediaType)) throw new MediaError(400, '图片没有转换任务')
    if (retry) {
      if (r.playback === 'pending') return r
      if (r.playback !== 'failed' && r.playback !== 'cancelled') throw conflict()
      r.playback = 'pending'
    } else {
      if (r.playback === 'cancelled' || r.playback === 'cancelling') return r
      if (r.playback === 'pending') r.playback = 'cancelled'
      else if (r.playback === 'processing') r.playback = 'cancelling'
      else throw conflict()
    }
    r.changed = new Date()
    await tx.update(Item, { id }, { playback: r.playback, changed: r.changed })
    return r
  })
  if (row.playback === 'cancelling') storage.workers.get(id)?.controller.abort()
  storage.wake()
  return conversionState(access, row)
}
export const conversions = {
  conversion: operation(idInput, async (a, { id }) => {
    const row = await item(a, id)
    if (!video(row.mediaType)) throw new MediaError(400, '图片没有转换任务')
    return conversionState(a, row)
  }),
  retry: operation(idInput, (a, { id }) => modify(a, id, true)),
  cancel: operation(idInput, (a, { id }) => modify(a, id, false)),
}

async function convert(db: EntityManager, storage: Storage, row: ItemRow, signal: AbortSignal) {
  const claimed = await db.update(
    Item,
    { id: row.id, playback: row.playback, changed: row.changed, deleted: IsNull() },
    { playback: 'processing', changed: new Date() },
  )
  if (!claimed.affected) return
  const path = join(storage.root, row.path)
  const output = playback(path)
  const where = { id: row.id, deleted: IsNull(), playback: 'processing' as const }
  try {
    signal.throwIfAborted()
    await generate(path, false, signal)
    const playbackSize = await sizeOf(output)
    if (!playbackSize) throw new Error('Missing playback')
    const playbackHash = await digest(output, signal)
    signal.throwIfAborted()
    const result = await db.update(Item, where, { playback: 'ready', playbackSize, playbackHash, changed: new Date() })
    if (result.affected) return
  } catch (error) {
    if (!signal.aborted) storage.report(error)
    await db.update(Item, where, { playback: signal.aborted ? 'pending' : 'failed', changed: new Date() })
  }
  await clearConversion(db, storage, row)
}
async function clearConversion(db: EntityManager, storage: Storage, row: ItemRow) {
  const where = { id: row.id, playback: 'cancelling' as const, deleted: IsNull() }
  try {
    await remove(playback(join(storage.root, row.path)))
    await db.update(Item, where, { playback: 'cancelled', changed: new Date() })
  } catch (error) {
    storage.report(error)
    await db.update(Item, where, { changed: new Date() })
  }
}
export async function maintain(db: EntityManager, storage: Storage, signal: AbortSignal) {
  signal.throwIfAborted()
  if (storage.workers.size) return
  await db.update(Item, { deleted: IsNull(), playback: 'processing' }, { ...pending, changed: new Date() })
  const unfinished = await db.find(Item, {
    where: { playback: 'cancelling', deleted: IsNull() },
    order: { changed: 'ASC' },
    take: 100,
  })
  for (const row of unfinished) {
    signal.throwIfAborted()
    await clearConversion(db, storage, row)
  }
  while (storage.available && !signal.aborted) {
    const row = await db.findOne(Item, {
      where: [
        { deleted: IsNull(), playback: 'pending' },
        { deleted: IsNull(), playback: 'failed', changed: LessThan(new Date(Date.now() - 300000)) },
      ],
      order: { createdAt: 'ASC', id: 'ASC' },
    })
    if (!row || storage.workers.size) return
    const { id } = row
    // Make cancellation available while the database claim is still in flight.
    const controller = new AbortController()
    const done = convert(db, storage, row, AbortSignal.any([controller.signal, signal]))
    storage.workers.set(id, { controller, done })
    try {
      await done
    } finally {
      storage.workers.delete(id)
    }
  }
}
