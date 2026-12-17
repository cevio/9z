import { z } from 'zod'
import { resumeDocumentSchema, resumePublicDocumentSchema } from './document.js'
import { DEFAULT_RESUME_SHARE_THEME, resumeShareThemeSchema } from './share-theme.js'

export * from './document.js'
export * from './share-theme.js'
export const workspaceTag = (key: string, resumeId = '') => `"${key}:${resumeId}"`
export const resumeCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const resumeRecordSchema = z.strictObject({
  id: z.uuid(),
  revision: z.number().int().positive(),
  document: resumeDocumentSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export const resumeShareSchema = z.strictObject({
  id: z.uuid(),
  revision: z.number().int().positive(),
  note: z.string().max(120),
  theme: resumeShareThemeSchema.default(DEFAULT_RESUME_SHARE_THEME),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
  status: z.enum(['active', 'expired', 'revoked']),
})
export const resumeErrorKindSchema = z.enum([
  'unauthorized',
  'conflict',
  'precondition',
  'invalid',
  'not-found',
  'unavailable',
  'forbidden',
])
export type ResumeErrorKind = z.infer<typeof resumeErrorKindSchema>
export const RESUME_ERROR_CODES: Record<ResumeErrorKind | 'origin', number> = {
  unauthorized: 87001,
  conflict: 87002,
  precondition: 87002,
  invalid: 87003,
  'not-found': 87004,
  unavailable: 87005,
  origin: 87006,
  forbidden: 87007,
}
export const empty = z.strictObject({})
const expectedRevision = z.number().int().nonnegative()
export const resumeShareCommandSchema = z.strictObject({
  expectedRevision,
  theme: resumeShareThemeSchema.default(DEFAULT_RESUME_SHARE_THEME),
  days: z.union([z.literal(1), z.literal(7), z.literal(30)]),
  note: z
    .string()
    .trim()
    .max(120)
    .refine(value => !value.includes('\u0000')),
})
export const sharePageSize = 20
export const adminPageSize = 10
export const resumeAcknowledgedSchema = z.strictObject({ done: z.literal(true) })
export const resumeWorkspaceSchema = z.strictObject({ resume: resumeRecordSchema.nullable() })
export const resumeSharePageSchema = z.strictObject({
  items: z.array(resumeShareSchema).max(sharePageSize),
  total: z.number().int().nonnegative(),
  page: z.number().int(),
})
export const resumeCreatedShareSchema = z.strictObject({ share: resumeShareSchema, code: resumeCodeSchema })
export const sharedResumeSchema = z.strictObject({
  document: resumePublicDocumentSchema,
  theme: resumeShareThemeSchema.default(DEFAULT_RESUME_SHARE_THEME),
  expiresAt: z.iso.datetime(),
})
export type ResumeWorkspace = z.infer<typeof resumeWorkspaceSchema>
export type SharePage = z.infer<typeof resumeSharePageSchema>
export type CreatedShare = z.infer<typeof resumeCreatedShareSchema>
export type ResumeRecord = z.infer<typeof resumeRecordSchema>
export type ResumeShare = z.infer<typeof resumeShareSchema>
export type SharedResume = z.infer<typeof sharedResumeSchema>

export const saveInput = z.strictObject({ expectedRevision, document: resumeDocumentSchema })
export const deleteInput = z.strictObject({ expectedRevision })
export const byId = z.strictObject({ id: z.uuid() })
export const byCode = z.strictObject({ code: resumeCodeSchema })
export const adminDelete = byId.extend({ expectedRevision })
export const listInput = z.strictObject({ page: z.int().min(1).max(1000000) })
const filter = listInput.extend({
  keyword: z
    .string()
    .trim()
    .max(160)
    .refine(value => !value.includes('\0'))
    .optional(),
  order: z.enum(['asc', 'desc']).optional(),
})
export const resumesFilter = filter.extend({ hasShares: z.boolean().optional() })
export const sharesFilter = filter.extend({
  resumeId: z.uuid().optional(),
  status: resumeShareSchema.shape.status.optional(),
  theme: resumeShareThemeSchema.optional(),
})
export type ListFilters = z.infer<typeof resumesFilter> & z.infer<typeof sharesFilter>
export type AdminSummary = {
  id: string
  account: string | null
  name: string
  title: string
  city: string
  createdAt: string
  updatedAt: string
  revision: number
  shares: number
}
export type AdminRow = { resume: AdminSummary; share: ResumeShare | null }
export type AdminList = { items: AdminRow[]; page: number; total: number }
export type AdminDetail = AdminRow &
  (
    | { kind: 'draft'; document: import('./document.js').ResumeDocument }
    | { kind: 'share'; document: import('./document.js').ResumePublicDocument }
  )
