import type { BlogPostRow } from '../entities/post.js'

type TaggedPost = BlogPostRow & { tags: { id: string; name: string; slug: string }[] }

function summary(post: TaggedPost) {
  const { id, categoryId, title, slug, summary, coverUrl, status, tags, createdAt, updatedAt, publishedAt } = post
  return {
    id,
    categoryId,
    title,
    slug,
    summary,
    coverUrl,
    status,
    tags,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    publishedAt: publishedAt?.toISOString() ?? null,
  }
}

export function postListResult({ items, nextCursor }: { items: TaggedPost[]; nextCursor: string | null }) {
  return { items: items.map(summary), nextCursor }
}

export function postChangeResult({ id, status }: Pick<BlogPostRow, 'id' | 'status'>) {
  return { id, status }
}

export function postReadResult(post: TaggedPost) {
  const { content, version, viewCount } = post
  return { ...summary(post), content, version, viewCount }
}
