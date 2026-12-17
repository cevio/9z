import type { Definition, PhrasingContent, RootContent } from 'mdast'
import type { Content, ContentText } from 'pdfmake/interfaces.js'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'

const parser = unified().use(remarkParse).use(remarkGfm).freeze()
const accent = '#2856a1'

export function pdfExternalLink(value: string): string | undefined {
  try {
    const url = new URL(value)
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? value : undefined
  } catch {
    return undefined
  }
}

function inline(nodes: readonly PhrasingContent[], definitions: Map<string, Definition>): ContentText[] {
  return nodes.flatMap((node): ContentText[] => {
    switch (node.type) {
      case 'text':
        return [{ text: node.value }]
      case 'break':
        return [{ text: '\n' }]
      case 'inlineCode':
        return [{ text: node.value, background: '#edf1f6', fontSize: 9 }]
      case 'strong':
        return [{ text: inline(node.children, definitions), bold: true }]
      case 'emphasis':
        return [{ text: inline(node.children, definitions), italics: true }]
      case 'delete':
        return [{ text: inline(node.children, definitions), decoration: 'lineThrough' }]
      case 'link': {
        const link = pdfExternalLink(node.url)
        return [{ text: inline(node.children, definitions), ...(link ? { link, color: accent } : {}) }]
      }
      case 'linkReference': {
        const link = pdfExternalLink(definitions.get(node.identifier)?.url ?? '')
        return [{ text: inline(node.children, definitions), ...(link ? { link, color: accent } : {}) }]
      }
      case 'image': {
        const link = pdfExternalLink(node.url)
        return [{ text: node.alt || '图片', ...(link ? { link, color: accent } : {}) }]
      }
      case 'imageReference': {
        const link = pdfExternalLink(definitions.get(node.identifier)?.url ?? '')
        return [{ text: node.alt || '图片', ...(link ? { link, color: accent } : {}) }]
      }
      case 'footnoteReference':
        return [{ text: `[${node.identifier}]`, fontSize: 8 }]
      default:
        return []
    }
  })
}

function blocks(nodes: readonly RootContent[], definitions: Map<string, Definition>): Content[] {
  return nodes.flatMap((node): Content[] => {
    switch (node.type) {
      case 'paragraph':
        return [{ text: inline(node.children, definitions), margin: [0, 0, 0, 6] }]
      case 'heading':
        return [
          {
            text: inline(node.children, definitions),
            bold: true,
            fontSize: Math.max(11, 17 - node.depth),
            color: accent,
            margin: [0, 8, 0, 6],
            headlineLevel: 2,
          },
        ]
      case 'code':
        return [
          {
            text: node.value || ' ',
            fontSize: 9,
            preserveLeadingSpaces: true,
            background: '#edf1f6',
            margin: [0, 4, 0, 8],
          },
        ]
      case 'blockquote':
        return [{ stack: blocks(node.children, definitions), color: '#58697f', margin: [12, 2, 0, 8] }]
      case 'list': {
        const items = node.children.map(item => ({
          stack: [
            ...(typeof item.checked === 'boolean' ? [{ text: item.checked ? '[x]' : '[ ]', fontSize: 9 }] : []),
            ...blocks(item.children, definitions),
          ],
        }))
        return [
          node.ordered
            ? { ol: items, start: node.start ?? 1, margin: [0, 0, 0, 6] }
            : { ul: items, margin: [0, 0, 0, 6] },
        ]
      }
      case 'table': {
        const width = node.children[0]?.children.length ?? 0
        if (!width) return []
        return [
          {
            table: {
              headerRows: 1,
              widths: Array(width).fill('*'),
              body: node.children.map((row, index) =>
                row.children.map((cell, column) => ({
                  text: inline(cell.children, definitions),
                  bold: index === 0,
                  fontSize: width > 5 ? 8 : 9,
                  alignment: node.align?.[column] ?? 'left',
                  ...(index === 0 ? { fillColor: '#edf1f6' } : {}),
                })),
              ),
            },
            layout: 'lightHorizontalLines',
            margin: [0, 4, 0, 8],
          },
        ]
      }
      case 'thematicBreak':
        return [{ text: '────────────────────────', color: '#dce3ec', margin: [0, 4, 0, 8] }]
      case 'footnoteDefinition':
        return [
          {
            stack: [{ text: `[${node.identifier}]`, bold: true }, ...blocks(node.children, definitions)],
            fontSize: 9,
            margin: [0, 4, 0, 8],
          },
        ]
      default:
        return []
    }
  })
}

export function markdownPdfContent(source: string): Content[] {
  const root = parser.parse(source)
  const definitions = new Map(
    root.children.filter((node): node is Definition => node.type === 'definition').map(node => [node.identifier, node]),
  )
  return blocks(root.children, definitions)
}
