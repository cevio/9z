import { projectPublicDocument } from '../protocol/public-document.js'
import {
  workModes,
  RESUME_ENTRY_LIMIT,
  RESUME_SKILL_LIMIT,
  emptyResumeDocument,
  RESUME_SECTION_LABELS,
  RESUME_SHARE_THEMES,
  type ResumeDocument,
  type ResumePublicDocument,
  type ResumeSection,
  type ResumeShare,
  type ResumeShareTheme,
  resumeDocumentSchema,
} from '../protocol/contracts.js'

export const themes = Object.fromEntries(RESUME_SHARE_THEMES.map(t => [t.id, t.name])) as Record<
  ResumeShareTheme,
  string
>
export const themeKeys = RESUME_SHARE_THEMES.map(t => t.id)
export const chapterKeys = {
  inline: 'summary',
  job: 'jobPreference',
  work: 'workExperiences',
  project: 'projects',
  school: 'educations',
  skill: 'skills',
  extra: 'supplements',
} as const
export type ChapterKey = keyof typeof chapterKeys
export type EntryKind = Exclude<ChapterKey, 'inline' | 'job'>
export type PanelKind = Exclude<ChapterKey, 'inline'> | 'basic' | 'display'
export type EditKind = PanelKind | 'inline'
export type Edit = (kind: EditKind, item?: string | null, adding?: boolean) => void
export type Theme = ResumeShareTheme
export const panels = Object.keys(chapterKeys) as ChapterKey[]
export const keyName = (k: ChapterKey) => RESUME_SECTION_LABELS[chapterKeys[k]]
const keyFor = Object.fromEntries(panels.map(k => [chapterKeys[k], k])) as Record<ResumeSection, ChapterKey>
export const join = (...values: unknown[]) => values.filter(Boolean).join(' · ')
export const padded = (i: number) => String(i).padStart(2, '0')
const period = { start: '', end: '', current: false }
export const templates = {
  work: { company: '', position: '', ...period, description: '' },
  project: { name: '', role: '', ...period, description: '', contributions: '', outcome: '', url: '' },
  school: { school: '', major: '', degree: '', ...period },
  skill: { name: '', category: '', level: '' },
  extra: { title: '', description: '', date: '', url: '' },
}
export type Entry = Partial<
  typeof templates.work &
    typeof templates.project &
    typeof templates.school &
    typeof templates.skill &
    typeof templates.extra
> & { id: string }
export type Draft = {
  basic: ResumeDocument['basics']
  inline: string
  job: Omit<ResumeDocument['jobPreference'], 'workMode'> & { mode: string }
  display: { email: boolean; phone: boolean; wechat: boolean; order: ChapterKey[]; hidden: ChapterKey[] }
} & Record<EntryKind, Entry[]>
export function isEntry(k: string): k is EntryKind {
  return Object.hasOwn(templates, k)
}
export function fromDocument(doc: ResumeDocument | ResumePublicDocument): Draft {
  const { workMode, ...job } = doc.jobPreference
  const { basics } = doc
  const sections = 'display' in doc ? doc.display.sections : doc.sectionOrder.map(key => ({ key, visible: true }))
  function dates<T extends { startMonth: string; endMonth: string }>({ startMonth, endMonth, ...row }: T) {
    return { ...row, start: startMonth, end: endMonth }
  }
  const display =
    'display' in doc ? doc.display : { email: !!basics.email, phone: !!basics.phone, wechat: !!basics.wechat }
  return {
    basic: { ...emptyResumeDocument.basics, ...basics },
    inline: doc.summary,
    job: { ...job, mode: workModes[workMode] },
    work: doc.workExperiences.map(dates),
    school: doc.educations.map(dates),
    project: doc.projects.map(dates),
    skill: doc.skills,
    extra: doc.supplements,
    display: {
      email: display.email,
      phone: display.phone,
      wechat: display.wechat,
      order: sections.map(s => keyFor[s.key]),
      hidden: sections.filter(s => !s.visible).map(s => keyFor[s.key]),
    },
  }
}
export function toDocument(doc: Draft) {
  const { mode, ...job } = doc.job
  const { order, hidden, ...display } = doc.display
  const dates = ({ start, end, ...row }: Entry) => ({ ...row, startMonth: start, endMonth: end })
  return resumeDocumentSchema.parse({
    basics: doc.basic,
    summary: doc.inline,
    jobPreference: {
      ...job,
      workMode: Object.keys(workModes).find(k => workModes[k as keyof typeof workModes] === mode),
    },
    workExperiences: doc.work.map(dates),
    projects: doc.project.map(dates),
    educations: doc.school.map(dates),
    skills: doc.skill,
    supplements: doc.extra,
    display: { ...display, sections: order.map(key => ({ key: chapterKeys[key], visible: !hidden.includes(key) })) },
  })
}
export const entryLimit = (kind: EntryKind) => (kind === 'skill' ? RESUME_SKILL_LIMIT : RESUME_ENTRY_LIMIT)
export function previewDocument(doc: Draft) {
  return fromDocument(projectPublicDocument(toDocument(doc)))
}
export const labelOf = (v: Entry) => join(v.company || v.name || v.school || v.title, v.position || v.role)
export const jobText = (j: Draft['job']) => join(j.role, j.cities, j.mode, j.availability, j.salary)
export const dateText = (v: Entry) =>
  v.date?.replace('-', '.') || [v.start, v.current ? '至今' : v.end].filter(Boolean).join(' — ').replaceAll('-', '.')
export const descriptionOf = (v: Entry) =>
  [join(v.major, v.degree, v.category, v.level), v.description, v.contributions, v.outcome, v.url]
    .filter(Boolean)
    .join('\n')
export const filled = (doc: Draft, k: ChapterKey) =>
  k === 'job' ? !!jobText(doc.job) : k === 'inline' ? !!doc.inline.trim() : doc[k].length > 0
export const contactOf = (doc: Draft, full = false) => {
  const v = doc.basic
  return join(
    v.city,
    ...(['email', 'phone', 'wechat'] as const).map(k => (full || doc.display[k]) && v[k]),
    v.homepage,
    v.birthDate && `${v.birthDate} 出生`,
    v.workStartMonth && `${v.workStartMonth} 参加工作`,
  )
}
export const statusOf = (r: ResumeShare) => ({ revoked: '已撤销', active: '有效', expired: '已过期' })[r.status]
export function time(value: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}
