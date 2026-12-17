import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import type { EntityManager } from 'typeorm'
import { z } from 'zod'
import { homeSettings, homeLimit } from '../protocol/configs.js'
import { ProjectEntity, type ResourceRow } from '../entities/directory.js'
import {
  projectIdInputSchema,
  publicProjectInputSchema,
  publicCategoryInputSchema,
  ownedIdInputSchema,
} from '../protocol/schema.js'
import type { PublicEntry } from '../protocol/views.js'
import { categoryView, projectView, resourceView, resourceOrder } from './projections.js'
import { publicProject, publicCategories, resourceQuery, homeEntries } from './public-queries.js'
import { required } from './errors.js'

function snapshot<T>(
  manager: EntityManager,
  signal: AbortSignal | undefined,
  query: (db: EntityManager) => Promise<T>,
) {
  signal?.throwIfAborted()
  return manager.transaction('REPEATABLE READ', async db => {
    const result = await query(db)
    signal?.throwIfAborted()
    return result
  })
}

function read<S extends z.ZodType, T>(
  schema: S,
  query: (db: EntityManager, input: z.output<S>, signal?: AbortSignal) => Promise<T>,
) {
  return defineModelOperation({
    schema,
    inject: ['typeorm'],
    execute(input, { signal }, { typeorm }) {
      return snapshot(typeorm.manager, signal, db => query(db, input as z.output<S>, signal))
    },
  })
}
function publicEntry(row: ResourceRow): PublicEntry {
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
  const items = rows.map(publicEntry)
  return { category, items, total }
}
async function directory(db: EntityManager, slug: string) {
  const project = projectView(await publicProject(db, slug))
  const categories = (await publicCategories(db, project.id)).map(categoryView)
  return { project, categories }
}
const model = defineModel('resourceDirectory', {
  homeGroups: read(z.strictObject({}), db =>
    db.find(ProjectEntity, { select: { id: true, name: true }, where: { enabled: true }, order: resourceOrder }),
  ),
  home: defineModelOperation({
    schema: projectIdInputSchema,
    inject: ['typeorm', 'businessConfigs'],
    execute({ id }, { signal }, { typeorm, businessConfigs }) {
      return snapshot(typeorm.manager, signal, async db => {
        const row = await db.findOneBy(ProjectEntity, { id, enabled: true })
        if (!row) return null
        const project = projectView(row)
        const settings = businessConfigs.read(homeSettings)
        const limit = homeLimit(settings.limit, project.previewLimit)
        const categories = await publicCategories(db, id)
        signal?.throwIfAborted()
        const entries = await homeEntries(db, id, limit, settings.order === '最新添加')
        const sections = categories.flatMap(category => {
          const items = entries.filter(entry => entry.categoryId === category.id).map(publicEntry)
          return items.length ? [{ category: categoryView(category), items }] : []
        })
        return { project, sections }
      })
    },
  }),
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
