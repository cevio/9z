import { z } from 'zod'

export const defaultAdminPageSize = 20
const maxPageSize = 100
export const adminPageSizes = [10, defaultAdminPageSize, 50, maxPageSize] as const
export const adminPageSize = z.int().min(1).max(maxPageSize)
export const adminPagination = z.strictObject({
  page: z
    .int()
    .min(1)
    .max(Math.floor(Number.MAX_SAFE_INTEGER / maxPageSize))
    .default(1),
  limit: adminPageSize.default(defaultAdminPageSize),
})
