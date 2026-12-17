import { z } from 'zod'
import { searchLimit } from './routes.js'
export const MAX_PROJECT_CATEGORIES = 64

export const resourceIdSchema = z.uuid().toLowerCase()
export const resourceSlugSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
export const themeColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .toLowerCase()
// PostgreSQL text and jsonb require valid Unicode without zero characters.
const validText = (value: string) => !value.includes('\0') && !/\p{Cs}/u.test(value)
const text = z.string().trim().refine(validText)
const query = text.max(searchLimit).default('')
const nameSchema = text.min(1).max(80)
const descriptionSchema = text.max(1000)
const sortOrderSchema = z.number().int().min(-1_000_000).max(1_000_000)
export const resourceUrlSchema = z
  .url({ abort: true })
  .refine(validText)
  .max(2048)
  .refine(value => {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  }, 'Only HTTP(S) links without embedded credentials are allowed')
export const resourceLinkSchema = z.strictObject({
  label: text.min(1).max(40),
  url: resourceUrlSchema,
  description: text.max(160).optional(),
})
export const resourceLinksSchema = z.array(resourceLinkSchema).min(1).max(8)
const projectFields = {
  slug: resourceSlugSchema,
  name: nameSchema,
  description: descriptionSchema,
  headline: text.max(100).nullable(),
  actionLabel: text.max(20).nullable(),
  supportsImages: z.boolean(),
  themeColor: themeColorSchema,
  previewLimit: z.number().int().min(1).max(12),
  enabled: z.boolean(),
  sortOrder: sortOrderSchema,
}
const categoryFields = {
  slug: resourceSlugSchema,
  name: nameSchema,
  description: descriptionSchema,
  enabled: z.boolean(),
  sortOrder: sortOrderSchema,
}
const entryFields = {
  title: text.min(1).max(160),
  description: descriptionSchema,
  coverUrl: resourceUrlSchema.nullable(),
  badge: text.max(32).nullable(),
  links: resourceLinksSchema,
  enabled: z.boolean(),
  sortOrder: sortOrderSchema,
}
const timestamps = { createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() }
export const projectSchema = z.strictObject({
  id: resourceIdSchema,
  ...projectFields,
  headline: projectFields.headline.default(null),
  actionLabel: projectFields.actionLabel.default(null),
  ...timestamps,
})
export const categorySchema = z.strictObject({
  id: resourceIdSchema,
  projectId: resourceIdSchema,
  ...categoryFields,
  ...timestamps,
})
export const resourceSchema = z.strictObject({
  id: resourceIdSchema,
  categoryId: resourceIdSchema,
  ...entryFields,
  badge: entryFields.badge.default(null),
  ...timestamps,
})
export type ResourceProject = z.infer<typeof projectSchema>
export type ResourceCategory = z.infer<typeof categorySchema>
export type ResourceEntry = z.infer<typeof resourceSchema>

export const createProjectInputSchema = z.strictObject({
  ...projectFields,
  headline: projectFields.headline.default(null),
  actionLabel: projectFields.actionLabel.default(null),
  description: descriptionSchema.default(''),
  previewLimit: projectFields.previewLimit.default(6),
  enabled: projectFields.enabled.default(true),
  sortOrder: sortOrderSchema.default(0),
})
export function definedChanges(input: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(input).filter(([key, value]) => key !== 'id' && key !== 'projectId' && value !== undefined),
  )
}
function hasChange(value: Record<string, unknown>) {
  return Object.keys(definedChanges(value)).length > 0
}
export const projectIdInputSchema = z.strictObject({ id: resourceIdSchema })
export const updateProjectInputSchema = z
  .strictObject(projectFields)
  .partial()
  .extend({ id: resourceIdSchema })
  .refine(hasChange, 'At least one change is required')
export const createCategoryInputSchema = z.strictObject({
  ...categoryFields,
  projectId: resourceIdSchema,
  description: descriptionSchema.default(''),
  enabled: categoryFields.enabled.default(true),
  sortOrder: sortOrderSchema.default(0),
})
export const ownedIdInputSchema = z.strictObject({ projectId: resourceIdSchema, id: resourceIdSchema })
export const updateCategoryInputSchema = z
  .strictObject(categoryFields)
  .partial()
  .extend({ id: resourceIdSchema, projectId: resourceIdSchema })
  .refine(hasChange, 'At least one change is required')
export const createResourceInputSchema = z.strictObject({
  ...entryFields,
  badge: entryFields.badge.default(null),
  projectId: resourceIdSchema,
  categoryId: resourceIdSchema,
  description: descriptionSchema.default(''),
  coverUrl: entryFields.coverUrl.default(null),
  enabled: entryFields.enabled.default(true),
  sortOrder: sortOrderSchema.default(0),
})
export const updateResourceInputSchema = z
  .strictObject({ ...entryFields, categoryId: resourceIdSchema })
  .partial()
  .extend({ id: resourceIdSchema, projectId: resourceIdSchema })
  .refine(hasChange, 'At least one change is required')
export const listProjectsInputSchema = z.strictObject({
  page: z.number().int().min(1).max(10_000).default(1),
  size: z.number().int().min(1).max(100).default(20),
})
export const listCategoriesInputSchema = listProjectsInputSchema.extend({ projectId: resourceIdSchema })
export const listResourcesInputSchema = listCategoriesInputSchema.extend({
  categoryId: resourceIdSchema.optional(),
  query,
})
export const publicProjectInputSchema = z.strictObject({
  project: resourceSlugSchema,
  query,
})
export const publicCategoryInputSchema = publicProjectInputSchema.extend({
  category: resourceSlugSchema,
  ...listProjectsInputSchema.shape,
})
export const projectRef = z.strictObject({ projectId: resourceIdSchema })
export const listMembersInputSchema = projectRef.extend({ page: listProjectsInputSchema.shape.page })
