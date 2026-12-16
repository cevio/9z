import { defineModel, type InferModel } from '@ainess/model'
import { type EntityManager, IsNull, In } from 'typeorm'
import { BlogPageEntity } from '../entities/page.js'
import { type BlogPagePosition, byId, managementList, pageInput, pagePosition, status } from '../protocol/inputs.js'
import { manage, existing, managementRows, BlogError } from './operations.js'

export function pageFilter(position?: BlogPagePosition | null) {
  if (position === undefined) return {}
  return { position: position === null ? IsNull() : In(position === 'both' ? [position] : [position, 'both']) }
}
async function lockedPage(db: EntityManager, id: string) {
  return existing(
    await db.getRepository(BlogPageEntity).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } }),
  )
}
function changeStatus(status: 'published' | 'archived') {
  return manage(byId, async (db, { id }) => {
    const page = await lockedPage(db, id)
    if (page.status === status) return page
    await db
      .getRepository(BlogPageEntity)
      .update({ id }, { status, ...(status === 'published' && { publishedAt: () => 'clock_timestamp()' }) })
    return db.getRepository(BlogPageEntity).findOneByOrFail({ id })
  })
}
const model = defineModel('blogPages', {
  list: manage(
    managementList.extend({ ...pagePosition.shape, status: status.optional() }),
    async (db, { position, status, ...input }) => {
      const query = db.createQueryBuilder(BlogPageEntity, 'page').where(pageFilter(position))
      if (status) query.andWhere({ status })
      query.select([
        'page.id',
        'page.slug',
        'page.title',
        'page.summary',
        'page.status',
        'page.position',
        'page.sortOrder',
        'page.publishedAt',
        'page.createdAt',
        'page.updatedAt',
      ])
      return managementRows(query, input, 'createdAt', 'DESC')
    },
  ),
  read: manage(byId, async (db, { id }) => existing(await db.getRepository(BlogPageEntity).findOneBy({ id }))),
  create: manage(pageInput, async (db, input) =>
    db.getRepository(BlogPageEntity).save({ ...input, status: 'draft' as const, publishedAt: null }),
  ),
  update: manage(pageInput.extend(byId.shape), async (db, { id, ...values }) => {
    const current = await lockedPage(db, id)
    if (pageInput.keyof().options.every(key => values[key] === current[key])) return current
    const pages = db.getRepository(BlogPageEntity)
    await pages.update({ id }, values)
    return pages.findOneByOrFail({ id })
  }),
  publish: changeStatus('published'),
  archive: changeStatus('archived'),
  delete: manage(byId, async (db, { id }) => {
    if ((await lockedPage(db, id)).status === 'published') throw new BlogError('conflict')
    await db.getRepository(BlogPageEntity).delete({ id })
    return { id, deleted: true }
  }),
})
declare module '@ainess/model' {
  interface ModelTypes {
    blogPages: InferModel<typeof model>
  }
}
export default model
