import {
  emptyResumeDocument,
  resumeDocumentSchema,
  resumePublicDocumentSchema,
  type ResumeDocument,
  type ResumePublicDocument,
} from './document.js'

export function projectPublicDocument(input: ResumeDocument): ResumePublicDocument {
  const document = resumeDocumentSchema.parse(input)
  const { email, phone, wechat, ...basics } = document.basics
  const projected = {
    ...document,
    basics: {
      ...basics,
      ...(document.display.email && email ? { email } : {}),
      ...(document.display.phone && phone ? { phone } : {}),
      ...(document.display.wechat && wechat ? { wechat } : {}),
    },
    sectionOrder: document.display.sections.filter(section => section.visible).map(section => section.key),
  }
  for (const key of ['workExperiences', 'projects', 'educations', 'skills', 'supplements'] as const) {
    Object.assign(projected, {
      [key]: document[key].filter(entry =>
        Object.entries(entry).some(([field, value]) => field !== 'id' && field !== 'current' && Boolean(value)),
      ),
    })
  }
  for (const section of document.display.sections) {
    if (!section.visible) Object.assign(projected, { [section.key]: emptyResumeDocument[section.key] })
  }
  const { display: _display, ...publicDocument } = projected
  return resumePublicDocumentSchema.parse(publicDocument)
}
