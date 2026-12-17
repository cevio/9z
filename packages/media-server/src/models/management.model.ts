import { defineModel, type InferModel } from '@ainess/model'
import { adminPagination } from '@9z/admin-shared/pagination'
import { userLevels } from '@9z/user-center-shared'
import { userProfileSchema } from '@9z/user-center-shared/users'
import { Any, IsNull, Not } from 'typeorm'
import { z } from 'zod'
import { Grant, Item, Upload, type UploadRow, type ItemRow } from '../entities/media.js'
import { operation, uuid, lockOwner, MediaError } from './access.js'
import { adminLimit, states, uploadStates } from '../protocol/media.js'
import { mediaFilters } from './library.js'
import { uploadInfo } from './uploads.js'

const ids = z.array(uuid)
const page = adminPagination.pick({ page: true })
type UploadWithItem = UploadRow & { item?: Pick<ItemRow, 'id' | 'deleted' | 'shareId' | 'playback'> | null }
const management = defineModel('mediaManagement', {
  access: operation(
    page.extend({ ids, enabled: z.boolean().optional() }),
    async ({ db }, { page, ids, enabled }) => {
      const start = (page - 1) * adminLimit
      const targets = enabled === undefined ? ids.slice(start, start + adminLimit) : ids
      const granted = new Set((await db.findBy(Grant, { owner: Any(targets) })).map(g => g.owner))
      const result = enabled === undefined ? ids : ids.filter(id => granted.has(id) === enabled)
      return {
        page,
        total: result.length,
        items: result.slice(start, start + adminLimit).map(id => ({ id, enabled: granted.has(id) })),
      }
    },
    'admin',
  ),
  save: operation(
    z.strictObject({ userId: uuid, enabled: z.boolean(), targetLevel: userProfileSchema.shape.level.nullable() }),
    async ({ db }, { userId: owner, enabled, targetLevel }) => {
      if (targetLevel !== userLevels.member) throw new MediaError(404, '内容不存在')
      return db.transaction(async tx => {
        await lockOwner(tx, owner)
        if (enabled) await tx.createQueryBuilder().insert().into(Grant).values({ owner }).orIgnore().execute()
        else {
          await tx.delete(Grant, { owner })
          await tx.update(Item, { owner, shareId: Not(IsNull()) }, { shareId: null })
        }
        return { userId: owner, enabled }
      })
    },
    'admin',
  ),
  uploads: operation(
    page.extend({
      owners: ids.optional(),
      keyword: z.string().optional(),
      ...mediaFilters.shape,
      status: z.enum([...Object.keys(uploadStates), ...Object.keys(states)]).optional(),
    }),
    async ({ db }, { page, owners, keyword, kind, status, visibility }) => {
      const query = db
        .createQueryBuilder(Upload, 'u')
        .leftJoinAndMapOne('u.item', Item.options.name, 'i', 'i.id=u.mediaId AND i.owner=u.owner')
        .select(['u', 'i.id', 'i.deleted', 'i.shareId', 'i.playback'])
      if (keyword)
        query.andWhere('(strpos(lower(u.filename),lower(:keyword))>0 OR u.owner=ANY(:owners))', { keyword, owners })
      if (kind) query.andWhere('u.mediaType LIKE :mime', { mime: `${kind}/%` })
      if (visibility)
        query
          .andWhere('i.id IS NOT NULL AND i.deleted IS NULL')
          .andWhere(visibility === 'private' ? 'i.shareId IS NULL' : 'i.shareId IS NOT NULL')
      if (status === 'deleted') query.andWhere('i.deleted IS NOT NULL')
      else if (status === 'uploading' || status === 'failed-upload')
        query.andWhere('u.status=:status', { status: status === 'uploading' ? status : 'failed' })
      else if (status === 'ready-upload') query.andWhere("u.status='ready' AND i.deleted IS NULL")
      else if (status) query.andWhere('i.playback=:status AND i.deleted IS NULL', { status })
      const [rows, total] = await query
        .orderBy('u.createdAt', 'DESC')
        .addOrderBy('u.id', 'DESC')
        .offset((page - 1) * adminLimit)
        .limit(adminLimit)
        .getManyAndCount()
      return {
        page,
        total,
        items: rows.map((row: UploadWithItem) => {
          const m = row.item
          return {
            ...uploadInfo(row),
            mediaId: m && !m.deleted ? m.id : null,
            owner: row.owner,
            createdAt: row.createdAt.toISOString(),
            deleted: !!m?.deleted,
            public: !!m?.shareId,
            playback: m?.playback,
          }
        }),
      }
    },
    'admin',
  ),
})
declare module '@ainess/model' {
  interface ModelTypes {
    mediaManagement: InferModel<typeof management>
  }
}
export default management
