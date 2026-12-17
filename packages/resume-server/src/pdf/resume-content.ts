import { workModes, type ResumePublicDocument, type ResumeSection } from '../protocol/contracts.js'

export type ResumeSectionDocument = Omit<ResumePublicDocument, 'basics' | 'sectionOrder'>

export function resumeSkillDetail(skill: Pick<ResumePublicDocument['skills'][number], 'category' | 'level'>) {
  return [skill.category, skill.level].filter(Boolean).join(' · ')
}

export function resumePersonalDateLines(basics: Pick<ResumePublicDocument['basics'], 'birthDate' | 'workStartMonth'>) {
  return [
    basics.birthDate ? `生日：${basics.birthDate}` : '',
    basics.workStartMonth ? `参加工作：${basics.workStartMonth}` : '',
  ].filter(Boolean)
}

export function resumePeriod(entry: { startMonth: string; endMonth: string; current: boolean }) {
  return [entry.startMonth, entry.current ? '至今' : entry.endMonth].filter(Boolean).join(' — ')
}

export function resumePreferenceLines(preference: ResumePublicDocument['jobPreference']) {
  return [
    [preference.role, preference.cities, workModes[preference.workMode], preference.availability]
      .filter(Boolean)
      .join(' / '),
    preference.salary ? `期望薪资：${preference.salary}` : '',
  ].filter(Boolean)
}

export function hasResumeSectionContent(section: ResumeSection, document: ResumeSectionDocument) {
  if (section === 'summary') return Boolean(document.summary)
  if (section === 'jobPreference') return resumePreferenceLines(document.jobPreference).length > 0
  return document[section].length > 0
}
