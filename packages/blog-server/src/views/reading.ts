import GithubSlugger from 'github-slugger'
import { toString as markdownText } from 'mdast-util-to-string'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'

export interface ArticleHeading {
  readonly id: string
  readonly title: string
  readonly level: 2 | 3
  readonly offset: number
}

export function readingInfo(markdown: string) {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(markdown)
  const slugger = new GithubSlugger()
  const headings: ArticleHeading[] = []
  visit(tree, 'heading', node => {
    if (node.depth > 3) return
    const title = markdownText(node).trim()
    const offset = node.position?.start.offset
    if (!title || offset === undefined) return
    headings.push({
      id: `lines-heading-${slugger.slug(title)}`,
      title,
      level: node.depth === 3 ? 3 : 2,
      offset,
    })
  })
  const text = markdownText(tree, { includeImageAlt: false })
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0
  const words = text.replace(/\p{Script=Han}/gu, ' ').match(/[\p{Letter}\p{Number}]+/gu)?.length ?? 0
  return { headings, minutes: Math.max(1, Math.ceil(han / 600 + words / 200)) }
}
