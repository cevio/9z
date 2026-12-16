import { toString as markdownText } from 'mdast-util-to-string'
import type { Heading, Image, Link, Paragraph, Root } from 'mdast'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'
const BLOG_POST_CONTENT_AUDIT_FINDING_LIMIT = 200

export type ContentAuditSeverity = 'block' | 'warning' | 'info'
export type ContentAuditField = 'title' | 'summary' | 'content' | 'category' | 'tags'

export type ContentAuditFinding = Readonly<{
  ruleId: string
  severity: ContentAuditSeverity
  source: 'project' | 'search-engine' | 'heuristic'
  field: ContentAuditField
  message: string
  suggestion: string
  location?: Readonly<{ line: number; column: number }>
}>

export type PostContentAuditReport = Readonly<{
  publishable: boolean
  findings: ContentAuditFinding[]
}>

export type PostContentAuditInput = Readonly<{
  title: string
  summary: string | null
  content: string
  taxonomy?: Readonly<{
    category: Readonly<{ name: string }>
    tags: readonly Readonly<{ name: string }>[]
  }>
}>

const MEANINGLESS_IMAGE_ALT = new Set(['image', 'img', 'photo', 'picture', '图片', '图像', '照片', '截图'])
const BROAD_TAXONOMY_NAMES = new Set([
  'general',
  'misc',
  'miscellaneous',
  'uncategorized',
  '其他',
  '其它',
  '内容',
  '文章',
  '未分类',
  '默认',
])
const HIDDEN_HTML_PATTERN = /(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|opacity\s*:\s*0)/iu
const RAW_H1_PATTERN = /<\s*h1(?:\s|>)/iu
const RECOMMENDED_TAG_LIMIT = 5
const RECOMMENDED_TAG_NAME_LENGTH = 20
export function auditPostContent(input: PostContentAuditInput): PostContentAuditReport {
  const tree = unified().use(remarkParse).parse(input.content) as Root
  const findings = [
    ...auditTitle(input.title),
    ...auditSummary(input.summary, input.title),
    ...auditMarkdown(tree),
    ...(input.taxonomy ? auditTaxonomy(input.taxonomy) : []),
  ]
  const blocks = findings.filter(finding => finding.severity === 'block')
  const advice = findings.filter(finding => finding.severity !== 'block')
  return {
    publishable: findings.every(finding => finding.severity !== 'block'),
    findings: [...blocks, ...advice].slice(0, BLOG_POST_CONTENT_AUDIT_FINDING_LIMIT),
  }
}

function auditTaxonomy(taxonomy: NonNullable<PostContentAuditInput['taxonomy']>): ContentAuditFinding[] {
  const findings: ContentAuditFinding[] = []
  const categoryName = normalizeText(taxonomy.category.name)
  if (BROAD_TAXONOMY_NAMES.has(categoryName)) {
    findings.push(
      finding('CATEGORY_TOO_BROAD', 'warning', 'category', '文章分类名称过于宽泛', '选择能够稳定概括文章主题的分类'),
    )
  }
  if (!taxonomy.tags.length) {
    findings.push(finding('TAGS_MISSING', 'info', 'tags', '文章没有设置标签', '需要建立主题关联时添加一至五个准确标签'))
    return findings
  }
  if (taxonomy.tags.length > RECOMMENDED_TAG_LIMIT) {
    findings.push(
      finding('TAGS_TOO_MANY', 'warning', 'tags', '文章标签较多，可能分散主题', '保留一至五个最能代表文章主题的标签'),
    )
  }
  const names = new Set<string>()
  for (const tag of taxonomy.tags) {
    const name = tag.name.trim()
    const normalized = normalizeText(name)
    if ([...name].length > RECOMMENDED_TAG_NAME_LENGTH) {
      findings.push(
        finding('TAG_TOO_LONG', 'warning', 'tags', '存在名称过长或句子化的标签', '将标签缩短为清晰的主题短语'),
      )
    }
    if (BROAD_TAXONOMY_NAMES.has(normalized)) {
      findings.push(finding('TAG_TOO_BROAD', 'warning', 'tags', '存在含义过于宽泛的标签', '改用能够描述具体主题的标签'))
    }
    if (normalized && normalized === categoryName) {
      findings.push(
        finding(
          'TAG_DUPLICATES_CATEGORY',
          'warning',
          'tags',
          '标签与文章分类重复',
          '删除重复标签或选择更具体的主题标签',
        ),
      )
    }
    if (normalized && names.has(normalized)) {
      findings.push(
        finding(
          'TAG_NORMALIZED_DUPLICATE',
          'warning',
          'tags',
          '存在大小写或字符形式不同但含义相同的标签',
          '合并重复标签并保留统一名称',
        ),
      )
    }
    if (normalized) names.add(normalized)
  }
  return findings
}

function auditTitle(title: string): ContentAuditFinding[] {
  const value = title.trim()
  const length = [...value].length
  if (length < 4)
    return [
      finding(
        'TITLE_TOO_SHORT',
        'warning',
        'title',
        '标题过短，可能无法清楚表达文章主题',
        '使用准确、完整的一句话标题',
      ),
    ]
  const chineseLength = [...value.matchAll(/[\p{Script=Han}]/gu)].length
  const tooLong = chineseLength > length / 2 ? length > 30 : length > 60
  return tooLong
    ? [finding('TITLE_TOO_LONG', 'warning', 'title', '标题可能在搜索结果中被截断', '缩短标题并把核心主题放在前面')]
    : []
}

function auditSummary(summary: string | null, title: string): ContentAuditFinding[] {
  const value = summary?.trim() ?? ''
  if (!value) return [finding('SUMMARY_MISSING', 'warning', 'summary', '文章没有独立摘要', '用一句话概括正文核心内容')]
  const length = [...value].length
  const findings: ContentAuditFinding[] = []
  if (length < 30)
    findings.push(
      finding('SUMMARY_TOO_SHORT', 'warning', 'summary', '摘要可能不足以概括正文', '补充文章解决的问题和主要内容'),
    )
  if (length > 80)
    findings.push(
      finding(
        'SUMMARY_TOO_LONG',
        'warning',
        'summary',
        '摘要过长，可能在搜索结果中被截断',
        '将摘要压缩到约 40 至 60 个中文字符',
      ),
    )
  if (normalizeText(value) === normalizeText(title))
    findings.push(
      finding(
        'SUMMARY_DUPLICATES_TITLE',
        'warning',
        'summary',
        '摘要与标题相同，没有提供额外信息',
        '补充正文的核心结论或适用场景',
      ),
    )
  return findings
}

function auditMarkdown(tree: Root): ContentAuditFinding[] {
  const findings: ContentAuditFinding[] = []
  const visibleText = collectVisibleText(tree)
  if (!visibleText) findings.push(finding('CONTENT_EMPTY', 'block', 'content', '正文没有有效可见内容', '补充文章正文'))
  if ([...visibleText].length < 300)
    findings.push(
      finding(
        'CONTENT_TOO_SHORT',
        'warning',
        'content',
        '正文内容较少，可能无法充分回答读者问题',
        '确认内容已经完整覆盖主题',
      ),
    )
  auditHeadings(tree, findings)
  auditParagraphs(tree, findings)
  auditImages(tree, findings)
  auditLinks(tree, findings)
  auditRawHtml(tree, findings)
  return findings
}

function collectVisibleText(tree: Root): string {
  const values: string[] = []
  visit(tree, node => {
    if (node.type === 'text' || node.type === 'code' || node.type === 'inlineCode') values.push(node.value)
    if (node.type === 'image' && node.alt) values.push(node.alt)
  })
  return values.join(' ').trim()
}

function auditHeadings(tree: Root, findings: ContentAuditFinding[]) {
  const headings: Heading[] = []
  visit(tree, 'heading', (heading): void => {
    headings.push(heading)
  })
  const first = headings[0]
  if (first && first.depth !== 1 && first.depth !== 2) {
    findings.push(
      finding(
        'CONTENT_HEADING_START',
        'block',
        'content',
        '正文的第一个标题必须是 H2',
        '将第一个正文标题改为二级标题',
        first,
      ),
    )
  }
  let previousDepth: number | undefined
  const titles = new Set<string>()
  for (const heading of headings) {
    const title = markdownText(heading).trim()
    if (heading.depth === 1)
      findings.push(
        finding(
          'CONTENT_H1_FORBIDDEN',
          'block',
          'content',
          '主题已经生成文章 H1，正文不能再包含 H1',
          '将一级标题改为 H2 或删除',
          heading,
        ),
      )
    if (!title)
      findings.push(
        finding('CONTENT_EMPTY_HEADING', 'block', 'content', '正文包含空标题', '填写标题文字或删除该标题', heading),
      )
    if (previousDepth !== undefined && heading.depth > previousDepth + 1)
      findings.push(
        finding(
          'HEADING_LEVEL_SKIPPED',
          'warning',
          'content',
          '正文标题层级发生跳跃',
          '按 H2、H3、H4 的顺序组织标题',
          heading,
        ),
      )
    const normalized = normalizeText(title)
    if (normalized && titles.has(normalized))
      findings.push(
        finding(
          'HEADING_DUPLICATED',
          'warning',
          'content',
          '正文中存在重复的小标题',
          '使用不同标题明确各章节内容',
          heading,
        ),
      )
    titles.add(normalized)
    previousDepth = heading.depth
  }
}

function auditParagraphs(tree: Root, findings: ContentAuditFinding[]) {
  visit(tree, 'paragraph', (paragraph: Paragraph) => {
    if ([...markdownText(paragraph).trim()].length > 300) {
      findings.push(
        finding(
          'PARAGRAPH_TOO_LONG',
          'warning',
          'content',
          '单个段落过长，阅读负担较大',
          '将段落拆分为更短的逻辑单元',
          paragraph,
        ),
      )
    }
  })
}

function auditImages(tree: Root, findings: ContentAuditFinding[]) {
  visit(tree, 'image', (image: Image) => {
    const alt = image.alt?.trim() ?? ''
    if (!alt)
      findings.push(
        finding('IMAGE_ALT_MISSING', 'warning', 'content', '正文图片缺少替代文本', '使用简短文字描述图片内容', image),
      )
    if (alt && MEANINGLESS_IMAGE_ALT.has(alt.toLocaleLowerCase()))
      findings.push(
        finding(
          'IMAGE_ALT_MEANINGLESS',
          'warning',
          'content',
          '图片替代文本没有描述具体内容',
          '说明图片展示的对象或信息',
          image,
        ),
      )
    if (!isSafeContentUrl(image.url))
      findings.push(
        finding(
          'CONTENT_IMAGE_SOURCE_INVALID',
          'block',
          'content',
          '正文图片地址无效或使用了不允许的协议',
          '改用 HTTPS 或站内相对图片地址',
          image,
        ),
      )
  })
}

function auditLinks(tree: Root, findings: ContentAuditFinding[]) {
  visit(tree, 'link', (link: Link) => {
    if (!isSafeContentUrl(link.url))
      findings.push(
        finding(
          'CONTENT_LINK_INVALID',
          'block',
          'content',
          '正文链接地址无效或使用了不允许的协议',
          '改用 HTTPS、邮件或站内相对地址',
          link,
        ),
      )
    const text = markdownText(link).trim().toLocaleLowerCase()
    if (['点击这里', '点这里', '详情', '更多', 'click here', 'here'].includes(text))
      findings.push(
        finding(
          'LINK_TEXT_MEANINGLESS',
          'warning',
          'content',
          '链接文字没有说明目标内容',
          '使用能描述目标页面的链接文字',
          link,
        ),
      )
  })
}

function auditRawHtml(tree: Root, findings: ContentAuditFinding[]) {
  visit(tree, 'html', html => {
    if (RAW_H1_PATTERN.test(html.value))
      findings.push(
        finding(
          'CONTENT_H1_FORBIDDEN',
          'block',
          'content',
          '主题已经生成文章 H1，正文不能再包含 H1',
          '删除 HTML H1 或改为 H2',
          html,
        ),
      )
    if (HIDDEN_HTML_PATTERN.test(html.value))
      findings.push(
        finding(
          'CONTENT_HIDDEN_KEYWORDS',
          'block',
          'content',
          '正文包含隐藏内容样式',
          '删除隐藏文本并自然表达主题',
          html,
        ),
      )
  })
}

function isSafeContentUrl(value: string): boolean {
  const url = value.trim()
  if (!url) return false
  if (/^(?:#|\/|\.\.?\/)/u.test(url)) return true
  return /^(?:https?:|mailto:)/iu.test(url)
}

function finding(
  ruleId: string,
  severity: ContentAuditSeverity,
  field: ContentAuditField,
  message: string,
  suggestion: string,
  node?: { position?: { start: { line: number; column: number } } | undefined },
): ContentAuditFinding {
  const location = node?.position?.start
  return {
    ruleId,
    severity,
    source: 'project',
    field,
    message,
    suggestion,
    ...(location ? { location: { line: location.line, column: location.column } } : {}),
  }
}

function normalizeText(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, '')
}
