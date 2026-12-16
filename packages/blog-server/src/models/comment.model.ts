import { defineModel, type InferModel } from '@ainess/model'
import { z } from 'zod'
import { BlogCommentEntity, type BlogCommentStatus } from '../entities/comment.js'
import { byId, commentText, id, managementList, order } from '../protocol/inputs.js'
import { BlogError, existing, manage, paginate } from './operations.js'

const reply = byId.extend({ replyContent: commentText.nullable() })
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
      const query = db.createQueryBuilder(BlogCommentEntity, 'comment')
      if (postId) query.andWhere({ postId })
      if (status) query.andWhere({ status })
      return paginate(query, input, 'createdAt', order === 'asc' ? 'ASC' : 'DESC')
    },
  ),
  read: manage(byId, async (db, { id }) => existing(await db.getRepository(BlogCommentEntity).findOneBy({ id }))),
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
