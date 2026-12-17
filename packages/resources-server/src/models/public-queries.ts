import type { EntityManager } from 'typeorm'
import { ProjectEntity, CategoryEntity, ResourceEntity } from '../entities/directory.js'
import { resourceOrder } from './projections.js'
import { ResourcesError } from './errors.js'

export async function publicProject(manager: EntityManager, slug: string) {
  const project = await manager.getRepository(ProjectEntity).findOneBy({ slug, enabled: true })
  if (!project) throw new ResourcesError('NOT_FOUND')
  return project
}
export function publicCategories(manager: EntityManager, projectId: string) {
  return manager.getRepository(CategoryEntity).find({ where: { projectId, enabled: true }, order: resourceOrder })
}
export function resourceQuery(manager: EntityManager, projectId: string, query: string, publicOnly: boolean) {
  const builder = manager
    .getRepository(ResourceEntity)
    .createQueryBuilder('entry')
    .innerJoin(CategoryEntity.options.name, 'category', 'category.id = entry.categoryId')
    .where('category.projectId = :projectId', { projectId })
  if (publicOnly) builder.andWhere('entry.enabled = true AND category.enabled = true')
  if (query)
    builder.andWhere('(entry.title ILIKE :query OR entry.description ILIKE :query)', {
      query: `%${query.replace(/[\\%_]/g, '\\$&')}%`,
    })
  return builder.orderBy('entry.sortOrder', 'ASC').addOrderBy('entry.createdAt', 'DESC').addOrderBy('entry.id', 'ASC')
}
