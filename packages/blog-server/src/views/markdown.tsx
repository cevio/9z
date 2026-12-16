'use client'

import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import type { ArticleHeading } from './reading.js'

export function MarkdownContent({
  children,
  headings = [],
  allowImages = true,
}: {
  readonly children: string
  readonly headings?: readonly ArticleHeading[]
  readonly allowImages?: boolean
}) {
  const ids = new Map(headings.map(heading => [heading.offset, heading.id]))
  return (
    <ReactMarkdown
      skipHtml
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeHighlight]}
      components={{
        h1: ({ children: label, node, ...props }) => (
          <h2 {...props} id={ids.get(node?.position?.start.offset ?? -1)}>
            {label}
          </h2>
        ),
        h2: ({ children: label, node, ...props }) => (
          <h2 {...props} id={ids.get(node?.position?.start.offset ?? -1)}>
            {label}
          </h2>
        ),
        h3: ({ children: label, node, ...props }) => (
          <h3 {...props} id={ids.get(node?.position?.start.offset ?? -1)}>
            {label}
          </h3>
        ),
        a: ({ children: label, href, node: _node, ...props }) =>
          href ? (
            <a
              {...props}
              href={href}
              {...(/^https?:\/\//i.test(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            >
              {label}
            </a>
          ) : (
            <span>{label}</span>
          ),
        img: ({ alt, node: _node, ...props }) =>
          allowImages ? <img {...props} alt={alt ?? ''} loading="lazy" /> : alt ? <span>{alt}</span> : null,
      }}
    >
      {children}
    </ReactMarkdown>
  )
}
