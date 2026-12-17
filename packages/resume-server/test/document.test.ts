import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyResumeDocument, resumeDocumentSchema } from '../dist/protocol/document.js'
import { projectPublicDocument } from '../dist/protocol/public-document.js'
import { ResumeEntity, SnapshotEntity, ShareEntity } from '../dist/entities/resume.js'

test('the original three tables, columns and private contact projection are preserved', () => {
  assert.deepEqual(
    [ResumeEntity, SnapshotEntity, ShareEntity].map(entity => [
      entity.options.tableName,
      Object.keys(entity.options.columns).length,
    ]),
    [
      ['resumes', 6],
      ['resume_snapshots', 5],
      ['resume_shares', 9],
    ],
  )
  const draft = structuredClone(emptyResumeDocument)
  draft.basics.email = 'hidden@example.org'
  draft.display.email = false
  const data = projectPublicDocument(resumeDocumentSchema.parse(draft))
  assert.ok(!('display' in data))
  assert.ok(!('email' in data.basics))
})

test('editor round-trips the full typed document, visibility and date formats without losing keys', async () => {
  const { fromDocument, toDocument } = await import('../dist/views/presentation.js')
  const draft = structuredClone(emptyResumeDocument)
  draft.basics.birthDate = '2000-01-02'
  draft.basics.workStartMonth = '2018-06'
  draft.jobPreference.workMode = 'hybrid'
  draft.display.sections.reverse()
  draft.display.sections[0].visible = false
  draft.projects.push({
    id: crypto.randomUUID(),
    name: '项目',
    role: '设计',
    url: 'https://example.org',
    contributions: '文档',
    description: '设计',
    outcome: '成果',
    startMonth: '2024-08',
    endMonth: '',
    current: true,
  })
  assert.deepEqual(toDocument(fromDocument(draft)), draft)
  assert.deepEqual(fromDocument(projectPublicDocument(draft)).display.order, [
    'skill',
    'school',
    'project',
    'work',
    'job',
    'inline',
  ])
})

test('PDF attachment filename strips separators and controls, cancellation stops generation', async () => {
  const { resumePdfFilename } = await import('../dist/pdf/document.js')
  const { renderResumePdf } = await import('../dist/pdf/render.js')
  assert.equal(resumePdfFilename('甲/乙\n"丙'), '甲乙丙-简历.pdf')
  assert.equal(resumePdfFilename('/'), '个人-简历.pdf')
  assert.equal(resumePdfFilename('𠮷\ud800\u0085'), '𠮷-简历.pdf')
  assert.equal(resumePdfFilename('林'.repeat(81)), `${'林'.repeat(80)}-简历.pdf`)
  const controller = new AbortController()
  const output = renderResumePdf(projectPublicDocument(emptyResumeDocument), controller.signal)
  controller.abort()
  await assert.rejects(output, { name: 'AbortError' })
})

test('preview and public snapshots both exclude otherwise empty dated entries marked current', async () => {
  const { fromDocument, previewDocument } = await import('../dist/views/presentation.js')
  const doc = structuredClone(emptyResumeDocument)
  doc.workExperiences.push({
    id: crypto.randomUUID(),
    company: '',
    position: '',
    description: '',
    startMonth: '',
    endMonth: '',
    current: true,
  })
  doc.display.email = false
  doc.basics.email = 'hidden@example.org'
  doc.display.sections[0].visible = false
  doc.summary = 'hidden'
  assert.deepEqual(previewDocument(fromDocument(doc)), fromDocument(projectPublicDocument(doc)))
})
