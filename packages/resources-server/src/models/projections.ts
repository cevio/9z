import { projectSchema, categorySchema, resourceSchema } from '../protocol/schema.js'
import type { ProjectRow, CategoryRow, ResourceRow } from '../entities/directory.js'
import type { z } from 'zod'
import { ResourcesError } from './errors.js'

function storedRow<T>(schema: z.ZodType<T>, row: { createdAt: Date; updatedAt: Date }) {
  const parsed = schema.safeParse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  })
  if (!parsed.success) throw new ResourcesError('UNAVAILABLE')
  return parsed.data
}
export function projectView(row: ProjectRow) {
  return storedRow(projectSchema, row)
}
export function categoryView(row: CategoryRow) {
  return storedRow(categorySchema, row)
}
export function resourceView(row: ResourceRow) {
  return storedRow(resourceSchema, row)
}
export const resourceOrder = { sortOrder: 'ASC', createdAt: 'DESC', id: 'ASC' } as const
