import { adminPagination } from '@9z/admin-shared/pagination'
import { z } from 'zod'

export const blogPagePositionSchema = z.enum(['navigation', 'sidebar', 'both'])
export type BlogPagePosition = z.output<typeof blogPagePositionSchema>

export const id = z.uuid().toLowerCase()
export const byId = z.strictObject({ id })
export const empty = z.strictObject({})
const text = (max: number) => z.string().trim().min(1).max(max)
const slug = (max: number) => text(max).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
const sortOrder = z.int32()
const external = z.url({ protocol: /^https?$/ }).max(2048)
const asset = z
  .union([
    external,
    z
      .string()
      .max(2048)
      .regex(/^\/(?!\/)[^\s]*$/),
  ])
  .nullable()
const description = text(500).nullable()
export const termSlug = slug(120)
export const entrySlug = slug(200)
export const bySlug = z.strictObject({ slug: entrySlug })
export const tagInput = z.strictObject({ name: text(100), slug: termSlug })
export const categoryInput = tagInput.extend({ description, sortOrder })
export const friendInput = z.strictObject({
  name: text(100),
  url: external,
  description,
  logoUrl: asset,
  enabled: z.boolean(),
  sortOrder,
})
const content = z.string().min(1).max(1_000_000)
export const postTagLimit = 20
export const postInput = z.strictObject({
  categoryId: id,
  title: text(200),
  slug: entrySlug,
  summary: description,
  content,
  tagIds: z
    .array(id)
    .max(postTagLimit)
    .refine(ids => new Set(ids).size === ids.length),
})
export const auditInput = postInput.pick({ categoryId: true, title: true, summary: true, content: true, tagIds: true })
export const pageInput = z.strictObject({
  title: text(200),
  slug: entrySlug,
  summary: text(500),
  content,
  position: blogPagePositionSchema.nullable(),
  sortOrder,
})
export const commentText = text(2000)
export const status = z.enum(['draft', 'published', 'archived'])
export const order = z.enum(['desc', 'asc']).default('desc')
const limit = z.int().min(1).max(100)
export { adminPagination as managementList }
const postFilters = { status: status.optional(), categoryId: id.optional() }
export const managedPostList = z.strictObject({ cursor: id.optional(), limit: limit.default(50), ...postFilters })
export const managedPostPage = adminPagination.extend(postFilters)
export const postOptions = adminPagination.extend({ query: text(200).optional() })
export const updatePost = postInput.extend(byId.shape)
const page = z.int().min(1).max(10000).optional()
const eitherPageOrCursor = (input: { page?: number; cursor?: string }) => !(input.page && input.cursor)
export const postList = z
  .strictObject({
    cursor: id.optional(),
    limit: limit.default(20),
    page,
    categorySlug: termSlug.optional(),
    tagSlug: termSlug.optional(),
  })
  .refine(eitherPageOrCursor)
export const search = z.strictObject({ query: text(100).min(2), limit: z.int().min(1).max(20).default(10) })
const year = z.int().min(1970).max(9999).optional()
const month = z.int().min(1).max(12).optional()
const months = z.strictObject({ year, month, startYear: year, startMonth: month, endYear: year, endMonth: month })
function validMonths({ year, month, startYear, startMonth, endYear, endMonth }: z.output<typeof months>) {
  if (startYear === undefined && startMonth === undefined && endYear === undefined && endMonth === undefined)
    return month === undefined || year !== undefined
  return (
    year === undefined &&
    month === undefined &&
    startYear !== undefined &&
    startMonth !== undefined &&
    endYear !== undefined &&
    endMonth !== undefined &&
    startYear * 12 + startMonth <= endYear * 12 + endMonth
  )
}
export const archiveFilter = months.refine(validMonths)
export const archiveMonthLimit = 120
const archiveFields = months.extend({ monthLimit: z.int().min(1).max(archiveMonthLimit).default(12) })
export const adminArchive = adminPagination.extend(archiveFields.shape).refine(validMonths)
export const archive = archiveFields
  .extend({ page, cursor: id.optional(), limit: z.int().min(0).max(100).default(10) })
  .refine(validMonths)
  .refine(eitherPageOrCursor)
export const pagePosition = z.strictObject({ position: blogPagePositionSchema.nullable().optional() })
export const visibleComments = z.strictObject({
  postSlug: entrySlug,
  limit: limit.default(20),
  order,
  cursor: id.optional(),
})
