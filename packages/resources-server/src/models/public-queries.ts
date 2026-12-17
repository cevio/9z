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
const listingOrder = Object.entries(resourceOrder).map(([column, direction]) => [`entry.${column}`, direction] as const)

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
  return builder.orderBy(Object.fromEntries(listingOrder))
}

// Rank only identifiers, then read the selected rows once for the entire block.
export function homeEntries(manager: EntityManager, projectId: string, limit: number, newest: boolean) {
  const order = listingOrder
    .filter(([field]) => !newest || field !== 'entry.sortOrder')
    .map(pair => pair.join(' '))
    .join(', ')
  const ranked = resourceQuery(manager, projectId, '', true)
    .orderBy()
    .select('entry.id', 'id')
    .addSelect(`row_number() OVER (PARTITION BY entry.categoryId ORDER BY ${order})`, 'position')
  return manager
    .createQueryBuilder(ResourceEntity, 'result')
    .innerJoin(`(${ranked.getQuery()})`, 'ranked', 'ranked.id = result.id AND ranked.position <= :limit', {
      ...ranked.getParameters(),
      limit,
    })
    .orderBy('ranked.position', 'ASC')
    .getMany()
}
