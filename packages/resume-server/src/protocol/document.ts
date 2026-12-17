import { z } from 'zod'

const markdown = (limit: number) =>
  z
    .string()
    .refine(value => !value.includes('\u0000'), '内容不能包含空字符')
    .refine(value => Array.from(value).length <= limit, '内容超过允许长度')
const text = (limit: number) =>
  z
    .string()
    .transform(value => value.trim().normalize('NFKC'))
    .pipe(markdown(limit))
const url = z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2048)])
const month = z.union([z.literal(''), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)])
const id = z.uuid()

export const resumeSectionSchema = z.enum([
  'summary',
  'jobPreference',
  'workExperiences',
  'projects',
  'educations',
  'skills',
  'supplements',
])
export type ResumeSection = z.infer<typeof resumeSectionSchema>
export const RESUME_SECTION_LABELS: Record<ResumeSection, string> = {
  summary: '个人简介',
  jobPreference: '求职意向',
  workExperiences: '工作经历',
  projects: '项目经历',
  educations: '教育经历',
  skills: '专业技能',
  supplements: '补充信息',
}

const basics = z.strictObject({
  name: text(160),
  title: text(160),
  avatarUrl: url,
  city: text(100),
  birthDate: z.union([z.literal(''), z.iso.date()]).default(''),
  workStartMonth: month.default(''),
  email: z.union([z.literal(''), z.email().max(320)]),
  phone: text(80),
  wechat: text(100),
  homepage: url,
})
const period = {
  startMonth: month,
  endMonth: month,
  current: z.boolean(),
}
const validPeriod = (entry: { startMonth: string; endMonth: string; current: boolean }) =>
  (!entry.current || !entry.endMonth) && (!entry.startMonth || !entry.endMonth || entry.endMonth >= entry.startMonth)

export const workExperienceSchema = z
  .strictObject({
    id,
    company: text(200),
    position: text(160),
    ...period,
    description: markdown(10000),
  })
  .refine(validPeriod, '请检查工作经历的起止时间')
export const projectSchema = z
  .strictObject({
    id,
    name: text(200),
    role: text(200),
    ...period,
    description: markdown(10000),
    contributions: markdown(10000),
    outcome: markdown(5000),
    url,
  })
  .refine(validPeriod, '请检查项目的起止时间')
export const educationSchema = z
  .strictObject({
    id,
    school: text(200),
    major: text(160),
    degree: text(80),
    ...period,
  })
  .refine(validPeriod, '请检查教育经历的起止时间')
export const skillSchema = z.strictObject({
  id,
  name: text(100),
  category: text(100),
  level: text(80),
})
export const supplementSchema = z.strictObject({
  id,
  title: text(200),
  description: markdown(5000),
  date: month,
  url,
})

export const RESUME_ENTRY_LIMIT = 50
export const RESUME_SKILL_LIMIT = 100
function entries<T extends z.ZodType<{ id: string }>>(schema: T, limit = RESUME_ENTRY_LIMIT) {
  return z
    .array(schema)
    .max(limit)
    .refine(items => new Set(items.map(item => item.id)).size === items.length, '条目标识不能重复')
}

export const workModes = { unspecified: '', onsite: '现场办公', remote: '远程工作', hybrid: '混合办公' }
const content = {
  summary: markdown(4000),
  jobPreference: z.strictObject({
    role: text(160),
    cities: text(300),
    workMode: z.enum(['unspecified', 'onsite', 'remote', 'hybrid']),
    availability: text(160),
    salary: text(160),
  }),
  workExperiences: entries(workExperienceSchema),
  projects: entries(projectSchema),
  educations: entries(educationSchema),
  skills: entries(skillSchema, RESUME_SKILL_LIMIT),
  supplements: entries(supplementSchema),
}
export const resumeDocumentSchema = z
  .strictObject({
    basics,
    ...content,
    display: z.strictObject({
      email: z.boolean(),
      phone: z.boolean(),
      wechat: z.boolean(),
      sections: z
        .array(z.strictObject({ key: resumeSectionSchema, visible: z.boolean() }))
        .length(resumeSectionSchema.options.length)
        .refine(items => new Set(items.map(item => item.key)).size === items.length, '章节不能重复'),
    }),
  })
  .refine(document => new TextEncoder().encode(JSON.stringify(document)).length <= 262144, '简历内容过大')

export const resumePublicDocumentSchema = z.strictObject({
  basics: basics.omit({ email: true, phone: true, wechat: true }).extend({
    email: basics.shape.email.optional(),
    phone: basics.shape.phone.optional(),
    wechat: basics.shape.wechat.optional(),
  }),
  ...content,
  sectionOrder: z
    .array(resumeSectionSchema)
    .max(resumeSectionSchema.options.length)
    .refine(items => new Set(items).size === items.length),
})
export type ResumeDocument = z.infer<typeof resumeDocumentSchema>
export type ResumePublicDocument = z.infer<typeof resumePublicDocumentSchema>

export const emptyResumeDocument: ResumeDocument = resumeDocumentSchema.parse({
  basics: { name: '', title: '', avatarUrl: '', city: '', email: '', phone: '', wechat: '', homepage: '' },
  summary: '',
  jobPreference: { role: '', cities: '', workMode: 'unspecified', availability: '', salary: '' },
  workExperiences: [],
  projects: [],
  educations: [],
  skills: [],
  supplements: [],
  display: {
    email: true,
    phone: false,
    wechat: false,
    sections: resumeSectionSchema.options.map(key => ({ key, visible: true })),
  },
})
