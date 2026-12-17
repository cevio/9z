import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces.js'
import { RESUME_SECTION_LABELS, type ResumePublicDocument, type ResumeSection } from '../protocol/contracts.js'
import {
  hasResumeSectionContent,
  resumePeriod,
  resumePersonalDateLines,
  resumePreferenceLines,
  resumeSkillDetail,
} from './resume-content.js'
import { markdownPdfContent, pdfExternalLink } from './markdown.js'

const accent = '#183255'

export function resumePdfFilename(name: string) {
  const safe = Array.from(name.replace(/[\p{Cc}\p{Cs}/\\:*?"<>|]/gu, '').trim())
    .slice(0, 80)
    .join('')
  return `${safe || '个人'}-简历.pdf`
}

function entryHeader(title: string, subtitle = '', date = ''): Content[] {
  return [
    {
      columns: [
        { text: title, bold: true, fontSize: 11.5 },
        { text: date, width: 115, alignment: 'right', color: '#58697f', fontSize: 9 },
      ],
      columnGap: 10,
      margin: [0, 4, 0, 4],
      headlineLevel: 2,
    },
    ...(subtitle ? [{ text: subtitle, color: '#58697f', margin: [0, 0, 0, 6] } as Content] : []),
  ]
}

function externalLink(value: string): Content[] {
  const link = pdfExternalLink(value)
  return link ? [{ text: value, link, color: '#2856a1', fontSize: 9, margin: [0, 0, 0, 6] }] : []
}

function sectionContent(section: ResumeSection, document: ResumePublicDocument): Content[] {
  switch (section) {
    case 'summary':
      return markdownPdfContent(document.summary)
    case 'jobPreference':
      return resumePreferenceLines(document.jobPreference).map(text => ({ text }))
    case 'workExperiences':
      return document.workExperiences.map(
        (entry): Content => ({
          stack: [
            ...entryHeader(entry.company, entry.position, resumePeriod(entry)),
            ...markdownPdfContent(entry.description),
          ],
          margin: [0, 0, 0, 10],
        }),
      )
    case 'projects':
      return document.projects.map(
        (entry): Content => ({
          stack: [
            ...entryHeader(entry.name, entry.role, resumePeriod(entry)),
            ...externalLink(entry.url),
            ...markdownPdfContent(entry.description),
            ...markdownPdfContent(entry.contributions),
            ...markdownPdfContent(entry.outcome),
          ],
          margin: [0, 0, 0, 12],
        }),
      )
    case 'educations':
      return document.educations.map(
        (entry): Content => ({
          stack: entryHeader(
            entry.school,
            [entry.major, entry.degree].filter(Boolean).join(' · '),
            resumePeriod(entry),
          ),
          margin: [0, 0, 0, 8],
        }),
      )
    case 'skills':
      return document.skills.map(
        (entry): Content => ({
          text: [{ text: entry.name, bold: true }, `  ${resumeSkillDetail(entry)}`],
          margin: [0, 0, 0, 4],
        }),
      )
    case 'supplements':
      return document.supplements.map(
        (entry): Content => ({
          stack: [
            ...entryHeader(entry.title, '', entry.date),
            ...externalLink(entry.url),
            ...markdownPdfContent(entry.description),
          ],
          margin: [0, 0, 0, 8],
        }),
      )
  }
}

export function createResumePdfDefinition(document: ResumePublicDocument): TDocumentDefinitions {
  const basics = document.basics
  const contacts = [basics.city, basics.email, basics.phone, basics.wechat ? `微信：${basics.wechat}` : ''].filter(
    Boolean,
  )
  const personalDates = resumePersonalDateLines(basics)
  return {
    pageSize: 'A4',
    pageMargins: [42, 36, 42, 38],
    info: { title: `${basics.name}-个人简历`, author: basics.name, creator: 'Zlooks', subject: basics.title },
    defaultStyle: { font: 'NotoSansSC', fontSize: 10, lineHeight: 1.2, color: '#182c47' },
    footer: (page, pages) => ({
      text: `${page} / ${pages}`,
      alignment: 'right',
      fontSize: 8,
      color: '#7b8798',
      margin: [42, 10, 42, 0],
    }),
    pageBreakBefore: (node, queries) => {
      if (!node.headlineLevel) return false
      // Column children and subtitles count as following nodes, even without any body text.
      const remainingHeight = node.startPosition.pageInnerHeight * (1 - node.startPosition.verticalRatio)
      const minimumHeight = node.headlineLevel === 1 ? 90 : 72
      return remainingHeight < minimumHeight || queries.getFollowingNodesOnPage().length === 0
    },
    content: [
      { text: basics.name, fontSize: 26, bold: true, color: accent, margin: [0, 0, 0, 5] },
      { text: basics.title, fontSize: 13, color: accent, margin: [0, 0, 0, 10] },
      { text: contacts.join('  ·  '), fontSize: 9, color: '#58697f', margin: [0, 0, 0, 4] },
      ...(personalDates.length
        ? [
            {
              text: personalDates.join('  ·  '),
              fontSize: 9,
              color: '#58697f',
              margin: [0, 0, 0, 4],
            } as Content,
          ]
        : []),
      ...externalLink(basics.homepage),
      ...document.sectionOrder
        .filter(section => hasResumeSectionContent(section, document))
        .flatMap((section): Content[] => [
          {
            text: RESUME_SECTION_LABELS[section],
            bold: true,
            fontSize: 13,
            color: accent,
            margin: [0, 14, 0, 8],
            headlineLevel: 1,
          },
          ...sectionContent(section, document),
        ]),
    ],
  }
}
