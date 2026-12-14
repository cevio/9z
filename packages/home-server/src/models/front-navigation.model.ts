import { frontNavigationSchema } from '@9z/home-shared'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import type {} from '@ainess/typeorm'
import { LessThan, type EntityManager } from 'typeorm'
import { z } from 'zod'
import { publicationEntity } from '../entities/home.js'

export async function readPublications(manager: EntityManager) {
  const records = await manager.getRepository(publicationEntity).find()
  return records.sort((a, b) => a.namespace.localeCompare(b.namespace))
}

const model = defineModel('frontNavigation', {
  publish: defineModelOperation({
    schema: frontNavigationSchema,
    inject: ['typeorm'],
    async execute(snapshot, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      const publications = typeorm.getRepository(publicationEntity)
      const { namespace, revision, entries } = snapshot
      const inserted = await publications
        .createQueryBuilder()
        .insert()
        .values(snapshot)
        .orIgnore()
        .returning('namespace')
        .execute()
      if (inserted.raw.length) return true

      // The predicate is evaluated by PostgreSQL even if another publisher wins the race.
      const update = await publications.update({ namespace, revision: LessThan(revision) }, { revision, entries })
      if (update.affected) return true
      const existing = await publications.findOneByOrFail({ namespace })
      return existing.revision === revision && JSON.stringify(existing.entries) === JSON.stringify(entries)
    },
  }),
  list: defineModelOperation({
    schema: z.null(),
    inject: ['typeorm'],
    async execute(_input, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      return readPublications(typeorm.manager)
    },
  }),
})

declare module '@ainess/model' {
  interface ModelTypes {
    frontNavigation: InferModel<typeof model>
  }
}
export default model
