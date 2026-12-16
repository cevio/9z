import { defineModel, type InferModel } from '@ainess/model'
import { z } from 'zod'
import type { EntityManager } from 'typeorm'
import { BlogPostEntity, type BlogPostRow } from '../entities/post.js'
import { BlogCommentEntity, type BlogCommentRow, type BlogCommentStatus } from '../entities/comment.js'
import { byId, commentText, id, managementList, order } from '../protocol/inputs.js'
import { BlogError, existing, manage, managementRows } from './operations.js'

const reply = byId.extend({ replyContent: commentText.nullable() })
type CommentWithPost = BlogCommentRow & { post: Pick<BlogPostRow, 'title' | 'slug' | 'status'> }

function commentsWithPost(db: EntityManager) {
  return db
    .createQueryBuilder<CommentWithPost>(BlogCommentEntity.options.name, 'comment')
    .innerJoinAndMapOne('comment.post', BlogPostEntity.options.name, 'post', 'post.id = comment.postId')
    .select(['comment', 'post.title', 'post.slug', 'post.status'])
}

function moderate(status: BlogCommentStatus) {
  return manage(byId, async (db, { id }) => {
    const comments = db.getRepository(BlogCommentEntity)
    const current = existing(await comments.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } }))
    if (current.status === status) return current
    await comments.update({ id }, { status })
    return comments.findOneByOrFail({ id })
  })
}

const model = defineModel('blogComments', {
  list: manage(
    managementList.extend({
      postId: id.optional(),
      status: z.enum(['pending', 'approved', 'rejected']).optional(),
      order,
    }),
    async (db, { postId, status, order, ...input }) => {
      const query = commentsWithPost(db)
      if (postId) query.andWhere({ postId })
      if (status) query.andWhere({ status })
      const page = await managementRows(query, input, 'createdAt', order === 'asc' ? 'ASC' : 'DESC')
      const selected = postId
        ? (page.items[0]?.post ??
          (await db.getRepository(BlogPostEntity).findOne({ select: { title: true }, where: { id: postId } })))
        : null
      return { ...page, postId: postId ?? null, postTitle: selected?.title ?? null }
    },
  ),
  read: manage(byId, async (db, { id }) => existing(await commentsWithPost(db).where({ id }).getOne())),
  approve: moderate('approved'),
  reject: moderate('rejected'),
  reply: manage(reply, async (db, { id, replyContent }) => {
    const comments = db.getRepository(BlogCommentEntity)
    const current = existing(await comments.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } }))
    if (current.replyContent === replyContent) return current
    await comments.update({ id }, { replyContent, repliedAt: replyContent ? () => 'clock_timestamp()' : null })
    return comments.findOneByOrFail({ id })
  }),
  delete: manage(byId, async (db, { id }) => {
    if (!(await db.getRepository(BlogCommentEntity).delete({ id })).affected) throw new BlogError('missing')
    return { id, deleted: true }
  }),
})
declare module '@ainess/model' {
  interface ModelTypes {
    blogComments: InferModel<typeof model>
  }
}
export default model
