import { reading } from '../protocol/configs.js'
import { createHash } from 'node:crypto'
import { defineModelOperation, type ModelCall } from '@ainess/model'
import type {} from '@ainess/ioredis'
import type { Context } from '@deepseek-ai/cordis'
import type { EntityManager, DataSourceOptions } from 'typeorm'
import { z } from 'zod'
import { BlogPostEntity } from '../entities/post.js'
import { BlogPostViewMarkEntity } from '../entities/post-view-mark.js'
import { BlogPostLikeEntity } from '../entities/post-like.js'
import { BlogCommentEntity, type BlogCommentRow } from '../entities/comment.js'
import { bySlug, commentText, entrySlug, visibleComments } from '../protocol/inputs.js'
import { operation, paginate, existing, requireUser, BlogError, type Viewer } from './operations.js'
import { publishedPosts, publicSummaries } from './post-queries.js'
import { summarizeUserAgent } from './user-agent.js'

function subject(viewer: Viewer) {
  const { userId, ipAddress, userAgent } = viewer ?? {}
  const crawler = /(?:^|[\s;(])(?:[^\s;()/]*(?:bot|spider|crawler)|slurp)(?:[\s;/)]|$)/i
  if (!userId && (!ipAddress || crawler.test(userAgent ?? ''))) return
  const value = userId ? `user:${userId}` : `anonymous:${ipAddress}\n${userAgent ?? ''}`
  return createHash('sha256').update(value).digest('hex')
}

function lockedPost(db: EntityManager, slug: string) {
  return publishedPosts(db)
    .select(['post.id', 'post.viewCount'])
    .andWhere({ slug })
    .setLock('pessimistic_write')
    .getOne()
    .then(existing)
}

const day = 86400000
async function viewCount(
  db: EntityManager,
  redis: Context['ioredis'],
  post: { id: string; slug: string; viewCount: number },
  { caller, signal }: ModelCall<Viewer>,
) {
  const subjectHash = subject(caller)
  if (!subjectHash) return post.viewCount
  const options = db.connection.options as Extract<DataSourceOptions, { type: 'postgres' }>
  const url = options.url ? new URL(options.url) : undefined
  const key = JSON.stringify([
    '9z-blog',
    url?.hostname || options.host,
    url?.port || options.port,
    db.connection.driver.database,
    db.connection.driver.schema,
    post.id,
    subjectHash,
  ])
  const now = Date.now()
  const cached = await redis.get(key).catch(() => null)
  signal?.throwIfAborted()
  if (cached) {
    const time = Date.parse(cached)
    if (time >= now - day && time <= now && new Date(time).toISOString() === cached) return post.viewCount
  }
  const value = await db.transaction(async tx => {
    const current = existing(
      await publishedPosts(tx)
        .select(['post.id', 'post.viewCount'])
        .andWhere({ id: post.id, slug: post.slug })
        .setLock('pessimistic_write')
        .getOne(),
    )
    signal?.throwIfAborted()
    const marks = tx.getRepository(BlogPostViewMarkEntity)
    const where = { postId: post.id, subjectHash }
    const mark = await marks.findOneBy(where)
    if (mark && mark.countedAt.getTime() >= now - day)
      return { countedAt: mark.countedAt, viewCount: current.viewCount }
    const countedAt = new Date(now)
    await marks.upsert({ ...where, countedAt }, ['postId', 'subjectHash'])
    await tx
      .getRepository(BlogPostEntity)
      .update(
        { id: post.id },
        { viewCount: () => '"view_count" + 1', updatedAt: () => '"updated_at"', version: () => '"version"' },
      )
    signal?.throwIfAborted()
    return { countedAt, viewCount: current.viewCount + 1 }
  })
  const ttl = value.countedAt.getTime() + day - Date.now()
  if (ttl > 0) await redis.set(key, value.countedAt.toISOString(), 'PX', ttl).catch(() => {})
  return value.viewCount
}

export const openPost = defineModelOperation({
  schema: bySlug,
  inject: ['typeorm', 'ioredis'],
  async execute({ slug }, call: ModelCall<Viewer>, { typeorm, ioredis }) {
    call.signal?.throwIfAborted()
    const db = typeorm.manager
    const row = await publishedPosts(db).andWhere({ slug }).getOne()
    if (!row) return null
    const { caller, signal } = call
    const count = await viewCount(db, ioredis, row, call)
    signal?.throwIfAborted()
    const likes = db.getRepository(BlogPostLikeEntity)
    const postId = row.id
    const likeCount = await likes.countBy({ postId })
    const viewerState = caller?.userId
      ? (await likes.existsBy({ postId, userId: caller.userId }))
        ? ('liked' as const)
        : ('not-liked' as const)
      : caller?.unavailable
        ? ('unavailable' as const)
        : ('anonymous' as const)
    const [summary] = await publicSummaries(db, [row])
    return { post: { ...summary, content: row.content }, engagement: { likeCount, viewCount: count, viewerState } }
  },
})

export const setLiked = operation(
  bySlug.extend({ liked: z.boolean() }),
  async (db, { slug, liked }, { caller, signal }) => {
    const userId = requireUser(caller)
    return db.transaction(async tx => {
      const { id: postId } = await lockedPost(tx, slug)
      signal?.throwIfAborted()
      const likes = tx.getRepository(BlogPostLikeEntity)
      if (liked) await likes.createQueryBuilder().insert().values({ postId, userId }).orIgnore().execute()
      else await likes.delete({ postId, userId })
      const likeCount = await likes.countBy({ postId })
      signal?.throwIfAborted()
      return { likeCount, liked }
    })
  },
)

function commentSnapshot({
  id,
  postId,
  userId,
  content,
  replyContent,
  repliedAt,
  createdAt,
  ipLocation,
  clientLabel,
  status,
}: BlogCommentRow) {
  return {
    id,
    postId,
    userId,
    content,
    replyContent,
    repliedAt: repliedAt?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
    location: ipLocation,
    client: clientLabel,
    pendingReview: status === 'pending',
  }
}
export type CommentSnapshot = ReturnType<typeof commentSnapshot>

export const createComment = defineModelOperation({
  schema: z.strictObject({ postSlug: entrySlug, content: commentText }),
  inject: ['typeorm', 'businessConfigs'],
  async execute({ postSlug, content }, { caller, signal }: ModelCall<Viewer>, { typeorm: db, businessConfigs }) {
    const userId = requireUser(caller)
    const { comments, review } = businessConfigs.read(reading)
    if (!comments) throw new BlogError('forbidden')
    const userAgent = caller?.userAgent ?? null
    return db.transaction(async tx => {
      const { id: postId } = await lockedPost(tx, postSlug)
      signal?.throwIfAborted()
      const repository = tx.getRepository(BlogCommentEntity)
      const approved =
        review === '直接显示' ||
        (review === '首次评论需审核' && (await repository.existsBy({ userId, status: 'approved' })))
      const row = await repository.save({
        postId,
        userId,
        content,
        userAgent,
        ipAddress: caller?.ipAddress ?? null,
        ipLocation: null,
        clientLabel: summarizeUserAgent(userAgent),
        status: approved ? 'approved' : 'pending',
        replyContent: null,
        repliedAt: null,
      })
      signal?.throwIfAborted()
      return commentSnapshot(row)
    })
  },
})

export const listComments = operation(visibleComments, async (db, { postSlug, order, ...input }, { caller }) => {
  const { id: postId } = existing(await publishedPosts(db).select('post.id').andWhere({ slug: postSlug }).getOne())
  const query = db
    .createQueryBuilder(BlogCommentEntity, 'comment')
    .innerJoin(BlogPostEntity.options.name, 'post', "post.id = comment.postId AND post.status = 'published'")
    .where({ postId })
  if (caller?.userId)
    query.andWhere("(comment.status = 'approved' OR (comment.status = 'pending' AND comment.userId = :userId))", {
      userId: caller.userId,
    })
  else query.andWhere({ status: 'approved' })
  const { items, nextCursor } = await paginate(query, input, 'createdAt', order === 'asc' ? 'ASC' : 'DESC')
  const total = input.cursor ? undefined : nextCursor ? await query.getCount() : items.length
  return { items: items.map(commentSnapshot), nextCursor, total }
})

export const recentComments = operation(
  z.strictObject({ limit: z.int().min(1).max(20).default(5) }),
  async (db, { limit }) => {
    const rows = (await db
      .createQueryBuilder(BlogCommentEntity, 'comment')
      .innerJoinAndMapOne(
        'comment.post',
        BlogPostEntity.options.name,
        'post',
        "post.id = comment.postId AND post.status = 'published'",
      )
      .select(['comment', 'post.id', 'post.slug', 'post.title'])
      .where({ status: 'approved' })
      .orderBy('comment.createdAt', 'DESC')
      .addOrderBy('comment.id', 'DESC')
      .limit(limit)
      .getMany()) as (BlogCommentRow & { post: { id: string; slug: string; title: string } })[]
    return rows.map(row => ({ post: row.post, comment: commentSnapshot(row) }))
  },
)
