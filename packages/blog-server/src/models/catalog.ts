import type { EntityManager, EntitySchema, FindOptionsWhere, DeepPartial } from 'typeorm'
import type { z } from 'zod'
import { byId, managementList } from '../protocol/inputs.js'
import { existing, manage, BlogError, managementRows } from './operations.js'

export function catalog<Row extends { id: string }, S extends z.ZodObject, U extends z.ZodType<{ id: string }>>(
  entity: EntitySchema<Row>,
  schema: S,
  update: U,
  sort: 'sortOrder' | 'name',
) {
  const byKey = (id: string) => ({ id }) as FindOptionsWhere<Row>
  async function read(db: EntityManager, { id }: { id: string }) {
    return existing(await db.getRepository(entity).findOneBy(byKey(id)))
  }
  return {
    list: manage(managementList, (db, input) =>
      managementRows(db.createQueryBuilder(entity, 'item'), input, sort, 'ASC'),
    ),
    read: manage(byId, read),
    create: manage(schema, async (db, input) => db.getRepository(entity).save({ ...input } as DeepPartial<Row>)),
    update: manage(update, async (db, input) => {
      const repo = db.getRepository(entity)
      const item = existing(await repo.findOne({ where: byKey(input.id), lock: { mode: 'pessimistic_write' } }))
      return repo.save(Object.assign(item, input))
    }),
    delete: manage(byId, async (db, { id }) => {
      if (!(await db.getRepository(entity).delete(byKey(id))).affected) throw new BlogError('missing')
      return { deleted: true, id }
    }),
  }
}
