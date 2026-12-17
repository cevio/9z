import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import type { EntityManager } from 'typeorm'
import type { z } from 'zod'
import { ProjectEntity } from '../entities/directory.js'
import { publicProjectInputSchema, publicCategoryInputSchema, ownedIdInputSchema } from '../protocol/schema.js'
import type { PublicEntry } from '../protocol/views.js'
import { categoryView, projectView, resourceView } from './projections.js'
import { publicProject, publicCategories, resourceQuery } from './public-queries.js'
import { required } from './errors.js'

function read<S extends z.ZodType, T>(
  schema: S,
  query: (db: EntityManager, input: z.output<S>, signal?: AbortSignal) => Promise<T>,
) {
  return defineModelOperation({
    schema,
    inject: ['typeorm'],
    execute(input, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      return typeorm.transaction('REPEATABLE READ', async db => {
        const result = await query(db, input as z.output<S>, signal)
        signal?.throwIfAborted()
        return result
      })
    },
  })
}
async function section(
  db: EntityManager,
  category: ReturnType<typeof categoryView>,
  query: string,
  limit: number,
  offset = 0,
) {
  const [rows, total] = await resourceQuery(db, category.projectId, query, true)
    .andWhere('entry.categoryId = :categoryId', { categoryId: category.id })
    .offset(offset)
    .limit(limit)
    .getManyAndCount()
  const items = rows.map((row): PublicEntry => {
    const { id, categoryId, title, description, badge, coverUrl, links } = resourceView(row)
    const { url, label } = links[0]
    return {
      id,
      categoryId,
      title,
      description,
      badge,
      coverUrl,
      linkCount: links.length,
      ...(links.length === 1 && { direct: { url, label } }),
    }
  })
  return { category, items, total }
}
async function directory(db: EntityManager, slug: string) {
  const project = projectView(await publicProject(db, slug))
  const categories = (await publicCategories(db, project.id)).map(categoryView)
  return { project, categories }
}
const model = defineModel('resourceDirectory', {
  project: read(publicProjectInputSchema, async (db, input, signal) => {
    const { project, categories } = await directory(db, input.project)
    const sections = []
    for (const category of categories) {
      signal?.throwIfAborted()
      sections.push(await section(db, category, input.query, project.previewLimit))
    }
    return { project, query: input.query, sections }
  }),
  category: read(publicCategoryInputSchema, async (db, input) => {
    const { project, categories } = await directory(db, input.project)
    const category = required(categories.find(item => item.slug === input.category))
    const { query, page, size } = input
    return { project, categories, query, page, size, ...(await section(db, category, query, size, (page - 1) * size)) }
  }),
  links: read(ownedIdInputSchema, async (db, { projectId, id }) => {
    const entry = await resourceQuery(db, projectId, '', true)
      .innerJoin(ProjectEntity.options.name, 'project', 'project.id = category.projectId AND project.enabled=true')
      .andWhere('entry.id=:id', { id })
      .getOne()
    return resourceView(required(entry)).links
  }),
})
declare module '@ainess/model' {
  interface ModelTypes {
    resourceDirectory: InferModel<typeof model>
  }
}
export default model
