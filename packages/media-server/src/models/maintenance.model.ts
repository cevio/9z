import { defineModel, defineModelOperation, type InferModel, type ModelCall } from '@ainess/model'
import { IsNull, LessThan, Not, type EntityManager } from 'typeorm'
import { Item, Upload } from '../entities/media.js'
import { expiry } from '../protocol/media.js'
import { empty, type Access } from './access.js'
import { cleanDeleted, maintain } from './processing.js'
import { discard } from './uploads.js'

type Storage = Access['storage']
async function sweep(db: EntityManager, storage: Storage, signal: AbortSignal) {
  const cutoff = new Date(Date.now() - expiry)
  const stale = await db.find(Upload, {
    where: { status: 'uploading', updatedAt: LessThan(cutoff) },
    order: { updatedAt: 'ASC' },
    take: 100,
  })
  for (const row of stale) {
    signal.throwIfAborted()
    try {
      await discard(db, storage.root, row.id, { userId: row.owner, cutoff })
    } catch (error) {
      storage.report(error)
    }
  }
  const removed = await db.find(Item, {
    where: { deleted: Not(IsNull()), cleaned: IsNull() },
    order: { deleted: 'ASC' },
    take: 100,
  })
  for (const row of removed) {
    signal.throwIfAborted()
    await cleanDeleted(db, storage, row)
  }
}

function task(run: typeof maintain) {
  return defineModelOperation({
    schema: empty,
    inject: ['typeorm', 'mediaStorage'],
    execute(_, { signal }: ModelCall<null>, { typeorm, mediaStorage }) {
      return run(typeorm.manager, mediaStorage, signal ?? mediaStorage.lifetime)
    },
  })
}

const model = defineModel('mediaMaintenance', { maintain: task(maintain), sweep: task(sweep) })
declare module '@ainess/model' {
  interface ModelTypes {
    mediaMaintenance: InferModel<typeof model>
  }
}
export default model
