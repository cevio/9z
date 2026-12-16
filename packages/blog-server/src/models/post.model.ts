import { defineModel, type InferModel } from '@ainess/model'
import { In, type EntityManager } from 'typeorm'
import type { z } from 'zod'
import { BlogCategoryEntity } from '../entities/category.js'
import { BlogPostEntity, type BlogPostRow } from '../entities/post.js'
import { BlogTagEntity } from '../entities/tag.js'
import { BlogPostTagEntity } from '../entities/post-tag.js'
import { postOperationScopes } from '../protocol/scopes.js'
import {
  adminArchive,
  auditInput,
  byId,
  managedPostList,
  managedPostPage,
  managementList,
  postOptions,
  updatePost,
  postInput,
  search,
  status,
} from '../protocol/inputs.js'
import { BlogError, existing, manage } from './operations.js'
import { auditPostContent, type PostContentAuditInput } from './post-content-audit.js'
import { adminPosts, adminPostPage, adminArchivePage, optionsByTitle, withTags } from './post-queries.js'

async function taxonomy(
  db: EntityManager,
  { categoryId, tagIds }: Pick<z.output<typeof postInput>, 'categoryId' | 'tagIds'>,
) {
  const category = existing(
    await db
      .getRepository(BlogCategoryEntity)
      .findOne({ where: { id: categoryId }, lock: { mode: 'pessimistic_read' } }),
  )
  const tags = tagIds.length
    ? await db.getRepository(BlogTagEntity).find({ where: { id: In(tagIds) }, lock: { mode: 'pessimistic_read' } })
    : []
  if (tags.length !== tagIds.length) throw new BlogError('missing')
  return { category, tags }
}
function check(input: PostContentAuditInput) {
  const audit = auditPostContent(input)
  if (!audit.publishable) throw new BlogError('blocked', audit)
}
async function find(db: EntityManager, id: string, lock = false) {
  return existing(
    await db
      .getRepository(BlogPostEntity)
      .findOne({ where: { id }, ...(lock && { lock: { mode: 'pessimistic_write' } }) }),
  )
}
async function detail(db: EntityManager, post: BlogPostRow) {
  return (await withTags(db, [post]))[0]
}
async function linkTags(db: EntityManager, postId: string, tagIds: string[]) {
  if (tagIds.length) await db.getRepository(BlogPostTagEntity).insert(tagIds.map(tagId => ({ postId, tagId })))
}

function changeStatus(operation: 'publish' | 'archive') {
  const status = operation === 'publish' ? 'published' : 'archived'
  return manage(
    byId,
    async (db, { id }) => {
      const current = await find(db, id, true)
      if (status === 'published') check(current)
      if (current.status === status) return detail(db, current)
      await db
        .getRepository(BlogPostEntity)
        .update(
          { id },
          { status, ...(status === 'published' && !current.publishedAt && { publishedAt: () => 'clock_timestamp()' }) },
        )
      return detail(db, await find(db, id))
    },
    postOperationScopes[operation],
  )
}
const model = defineModel('blogPosts', {
  list: manage(managedPostList, adminPosts, postOperationScopes.list),
  listPage: manage(managedPostPage, adminPostPage),
  search: manage(managementList.extend({ query: search.shape.query, status: status.optional() }), adminPostPage),
  archiveList: manage(adminArchive, adminArchivePage),
  options: manage(postOptions, optionsByTitle),
  read: manage(byId, async (db, { id }) => detail(db, await find(db, id)), postOperationScopes.read),
  audit: manage(
    auditInput,
    async (db, input) => auditPostContent({ ...input, taxonomy: await taxonomy(db, input) }),
    postOperationScopes.audit,
  ),
  create: manage(
    postInput,
    async (db, input) => {
      await taxonomy(db, input)
      const { tagIds, ...fields } = input
      const post = await db
        .getRepository(BlogPostEntity)
        .save({ ...fields, status: 'draft' as const, publishedAt: null })
      await linkTags(db, post.id, tagIds)
      return detail(db, post)
    },
    postOperationScopes.create,
  ),
  update: manage(
    updatePost,
    async (db, { id, ...input }, caller) => {
      const current = await detail(db, await find(db, id, true))
      if (caller?.scopes && current.status !== 'draft') throw new BlogError('forbidden')
      const { tagIds, ...fields } = input
      const changedTags = tagIds.length !== current.tags.length || current.tags.some(tag => !tagIds.includes(tag.id))
      if (
        !changedTags &&
        postInput
          .omit({ tagIds: true })
          .keyof()
          .options.every(key => fields[key] === current[key])
      )
        return current
      const refs = await taxonomy(db, input)
      if (current.status === 'published') check({ ...input, taxonomy: refs })
      await db.getRepository(BlogPostEntity).update({ id }, fields)
      if (changedTags) {
        await db.getRepository(BlogPostTagEntity).delete({ postId: id })
        await linkTags(db, id, tagIds)
      }
      return detail(db, await find(db, id))
    },
    postOperationScopes.update,
  ),
  publish: changeStatus('publish'),
  archive: changeStatus('archive'),
  delete: manage(
    byId,
    async (db, { id }) => {
      if ((await find(db, id, true)).status === 'published') throw new BlogError('conflict')
      await db.getRepository(BlogPostEntity).delete({ id })
      return { id, deleted: true }
    },
    postOperationScopes.delete,
  ),
})
declare module '@ainess/model' {
  interface ModelTypes {
    blogPosts: InferModel<typeof model>
  }
}
export default model
