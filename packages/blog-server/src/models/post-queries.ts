import { In, type EntityManager, type SelectQueryBuilder } from 'typeorm'
import type { z } from 'zod'
import { BlogCategoryEntity } from '../entities/category.js'
import { BlogPostEntity, type BlogPostRow, type BlogPostStatus } from '../entities/post.js'
import { BlogTagEntity } from '../entities/tag.js'
import { BlogPostTagEntity } from '../entities/post-tag.js'
import { existing, managementRows, paginate } from './operations.js'
import type {
  archive,
  search,
  postList,
  managedPostList,
  managedPostPage,
  postOptions,
  adminArchive,
} from '../protocol/inputs.js'

export function publishedPosts(db: EntityManager) {
  return db.createQueryBuilder(BlogPostEntity, 'post').where({ status: 'published' })
}

export const latestPostLimit = 5

export async function latestPosts(db: EntityManager) {
  const query = publishedPosts(db).select(['post.id', 'post.title', 'post.slug', 'post.summary', 'post.publishedAt'])
  const { items } = await paginate(query, { limit: latestPostLimit }, 'publishedAt', 'DESC')
  return items.map(({ id, title, slug, summary, publishedAt }) => ({
    id,
    title,
    slug,
    summary,
    publishedAt: existing(publishedAt),
  }))
}

function summaries(query: SelectQueryBuilder<BlogPostRow>) {
  return query.select([
    'post.id',
    'post.title',
    'post.slug',
    'post.summary',
    'post.categoryId',
    'post.status',
    'post.createdAt',
    'post.updatedAt',
    'post.publishedAt',
  ])
}
export async function withTags(db: EntityManager, rows: BlogPostRow[]) {
  const map = new Map<string, Array<{ id: string; name: string; slug: string }>>()
  if (rows.length) {
    const pairs = await db
      .createQueryBuilder(BlogPostTagEntity, 'link')
      .innerJoin(BlogTagEntity.options.name, 'tag', 'tag.id = link.tagId')
      .select('link.postId', 'postId')
      .addSelect('tag.id', 'id')
      .addSelect('tag.name', 'name')
      .addSelect('tag.slug', 'slug')
      .where('link.postId IN (:...ids)', { ids: rows.map(post => post.id) })
      .orderBy('tag.name', 'ASC')
      .addOrderBy('tag.id', 'ASC')
      .getRawMany<{ id: string; name: string; slug: string; postId: string }>()
    for (const { postId, ...tag } of pairs) {
      const tags = map.get(postId) ?? []
      tags.push(tag)
      map.set(postId, tags)
    }
  }
  return rows.map(post => ({ ...post, tags: map.get(post.id) ?? [] }))
}

export async function publicSummaries(db: EntityManager, rows: BlogPostRow[]) {
  const categories = await db.getRepository(BlogCategoryEntity).find({
    where: { id: In([...new Set(rows.map(p => p.categoryId))]) },
    select: { id: true, name: true, slug: true, description: true, sortOrder: true },
  })
  const byId = new Map(categories.map(category => [category.id, category]))
  return (await withTags(db, rows)).map(({ id, title, slug, summary, categoryId, publishedAt, updatedAt, tags }) => ({
    id,
    title,
    slug,
    summary,
    category: existing(byId.get(categoryId)),
    publishedAt: existing(publishedAt),
    updatedAt,
    tags,
  }))
}

export async function listPublished(db: EntityManager, input: z.output<typeof postList>) {
  const query = publishedPosts(db)
  if (input.categorySlug)
    query.innerJoin(
      BlogCategoryEntity.options.name,
      'category',
      'post.categoryId = category.id AND category.slug = :slug',
      { slug: input.categorySlug },
    )
  if (input.tagSlug)
    query
      .innerJoin(BlogPostTagEntity.options.name, 'link', 'link.postId = post.id')
      .innerJoin(BlogTagEntity.options.name, 'tag', 'tag.id = link.tagId AND tag.slug = :tag', { tag: input.tagSlug })
  const total = await query.getCount()
  const { items, nextCursor } = await paginate(summaries(query), input, 'publishedAt', 'DESC')
  return { items: await publicSummaries(db, items), nextCursor, total }
}

function pattern(term: string) {
  return `%${term.replace(/[\\%_]/g, '\\$&')}%`
}

function filteredPosts(
  db: EntityManager,
  {
    status,
    categoryId,
    query,
  }: {
    status?: BlogPostStatus
    categoryId?: string
    query?: string
  },
) {
  const posts = summaries(db.createQueryBuilder(BlogPostEntity, 'post'))
  if (status) posts.andWhere({ status })
  if (categoryId) posts.andWhere({ categoryId })
  if (query)
    posts.andWhere('(post.title ILIKE :pattern OR post.summary ILIKE :pattern OR post.content ILIKE :pattern)', {
      pattern: pattern(query),
    })
  return posts
}

export async function adminPosts(db: EntityManager, input: z.output<typeof managedPostList>) {
  const { items, nextCursor } = await paginate(filteredPosts(db, input), input, 'createdAt', 'DESC')
  return { items: await withTags(db, items), nextCursor }
}

export async function adminPostPage(db: EntityManager, input: z.output<typeof managedPostPage> & { query?: string }) {
  const page = await managementRows(filteredPosts(db, input), input, input.query ? 'updatedAt' : 'createdAt', 'DESC')
  return { ...page, items: await withTags(db, page.items) }
}

export async function optionsByTitle(db: EntityManager, input: z.output<typeof postOptions>) {
  const posts = db
    .createQueryBuilder(BlogPostEntity, 'post')
    .select(['post.id', 'post.title', 'post.slug', 'post.status'])
  if (input.query) posts.andWhere('post.title ILIKE :title', { title: pattern(input.query) })
  const page = await managementRows(posts, input, 'updatedAt', 'DESC')
  return { ...page, items: page.items.map(({ id, title, slug, status }) => ({ id, title, slug, status })) }
}

export function searchRows(db: EntityManager, input: z.output<typeof search> & { status: BlogPostStatus }) {
  return filteredPosts(db, input)
    .orderBy('post.updatedAt', 'DESC')
    .addOrderBy('post.id', 'DESC')
    .limit(input.limit)
    .getMany()
}

export function archiveMonths(db: EntityManager, limit?: number) {
  const month = "date_trunc('month', post.publishedAt AT TIME ZONE 'UTC')"
  return publishedPosts(db)
    .select(`EXTRACT(YEAR FROM ${month})::int`, 'year')
    .addSelect(`EXTRACT(MONTH FROM ${month})::int`, 'month')
    .addSelect('count(*)::int', 'count')
    .groupBy(month)
    .orderBy(month, 'DESC')
    .limit(limit)
    .getRawMany<{ year: number; month: number; count: number }>()
}

function archivePosts(db: EntityManager, input: z.output<typeof archive>) {
  const query = publishedPosts(db)
  const start = input.startYear ?? input.year
  if (start !== undefined) {
    const from = new Date(Date.UTC(start, (input.startMonth ?? input.month ?? 1) - 1, 1))
    const to = new Date(Date.UTC(input.endYear ?? start, input.endMonth ?? input.month ?? 12, 1))
    query.andWhere('post.publishedAt >= :from AND post.publishedAt < :to', { from, to })
  }
  return summaries(query)
}

export async function archiveRows(db: EntityManager, input: z.output<typeof archive>) {
  const query = archivePosts(db, input)
  const total = await query.getCount()
  return { ...(await paginate(query, input, 'publishedAt', 'DESC')), total }
}

export async function adminArchivePage(db: EntityManager, input: z.output<typeof adminArchive>) {
  const page = await managementRows(archivePosts(db, input), input, 'publishedAt', 'DESC')
  const months = await archiveMonths(db, input.monthLimit)
  return { ...page, months, items: await withTags(db, page.items) }
}

export async function connections(db: EntityManager, slug: string, limit: number) {
  const current = await publishedPosts(db).select('post.id').andWhere({ slug }).getOne()
  if (!current) return null
  const adjacent = (op: '<' | '>', order: 'DESC' | 'ASC') =>
    summaries(publishedPosts(db))
      .innerJoin(BlogPostEntity.options.name, 'anchor', 'anchor.id = :id', { id: current.id })
      .andWhere(`(post.publishedAt, post.id) ${op} (anchor.publishedAt, anchor.id)`)
      .orderBy('post.publishedAt', order)
      .addOrderBy('post.id', order)
      .limit(1)
      .getOne()
  const previous = await adjacent('<', 'DESC')
  const next = await adjacent('>', 'ASC')
  const related = await summaries(publishedPosts(db))
    .innerJoin(BlogPostTagEntity.options.name, 'links', 'links.postId = post.id')
    .innerJoin(BlogPostTagEntity.options.name, 'common', 'common.tagId = links.tagId AND common.postId = :id', {
      id: current.id,
    })
    .andWhere('post.id != :id')
    .groupBy('post.id')
    .orderBy('count(*)', 'DESC')
    .addOrderBy('post.publishedAt', 'DESC')
    .addOrderBy('post.id', 'DESC')
    .limit(limit)
    .getMany()
  const summariesById = new Map(
    (await publicSummaries(db, [...new Set([previous, next, ...related].filter(p => p !== null))])).map(post => [
      post.id,
      post,
    ]),
  )
  return {
    previousPost: previous ? existing(summariesById.get(previous.id)) : null,
    nextPost: next ? existing(summariesById.get(next.id)) : null,
    relatedPosts: related.map(row => existing(summariesById.get(row.id))),
  }
}
