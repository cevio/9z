import { friendLinks } from '../protocol/configs.js'
import { openPost, setLiked, listComments, createComment, recentComments } from './interactions.js'
import { defineModel, type InferModel } from '@ainess/model'
import { z } from 'zod'
import { BlogCategoryEntity } from '../entities/category.js'
import { BlogPostEntity } from '../entities/post.js'
import { BlogTagEntity } from '../entities/tag.js'
import { BlogFriendLinkEntity } from '../entities/friend-link.js'
import { BlogPageEntity } from '../entities/page.js'
import {
  archive,
  archiveMonthLimit,
  bySlug,
  empty,
  pagePosition,
  postList,
  search,
  termSlug,
} from '../protocol/inputs.js'
import { operation, existing } from './operations.js'
import { pageFilter } from './page.model.js'
import {
  archiveMonths,
  archiveRows,
  connections,
  latestPosts,
  listPublished,
  publicSummaries,
  publishedPosts,
  searchRows,
} from './post-queries.js'

const term = z.strictObject({ slug: termSlug })
const categoryFields = { id: true, name: true, slug: true, description: true, sortOrder: true }
const tagFields = { id: true, name: true, slug: true }
const pageFields = {
  id: true,
  title: true,
  slug: true,
  summary: true,
  position: true,
  sortOrder: true,
  publishedAt: true,
  updatedAt: true,
}
const model = defineModel('blogPublic', {
  openPost,
  setLiked,
  listComments,
  createComment,
  recentComments,
  listCategories: operation(empty, async db => {
    const rows = await db
      .createQueryBuilder(BlogCategoryEntity, 'category')
      .leftJoin(BlogPostEntity.options.name, 'post', "post.categoryId = category.id AND post.status = 'published'")
      .select(['category.id', 'category.name', 'category.slug', 'category.description', 'category.sortOrder'])
      .addSelect('count(post.id)::int', 'postCount')
      .groupBy('category.id')
      .orderBy('category.sortOrder', 'ASC')
      .addOrderBy('category.id', 'ASC')
      .limit(500)
      .getRawAndEntities()
    return rows.entities.map((category, i) => ({ ...category, postCount: rows.raw[i].postCount as number }))
  }),
  readCategory: operation(term, (db, { slug }) =>
    db.getRepository(BlogCategoryEntity).findOne({ where: { slug }, select: categoryFields }),
  ),
  readTag: operation(term, (db, { slug }) =>
    db.getRepository(BlogTagEntity).findOne({ where: { slug }, select: tagFields }),
  ),
  listTags: operation(empty, db =>
    db.getRepository(BlogTagEntity).find({ select: tagFields, order: { name: 'ASC', id: 'ASC' }, take: 1000 }),
  ),
  listFriends: operation(
    z.strictObject({ order: z.enum(friendLinks.fields.order.options).optional() }),
    (db, { order }) =>
      db.getRepository(BlogFriendLinkEntity).find({
        where: { enabled: true },
        select: { id: true, name: true, url: true, description: true, logoUrl: true, sortOrder: true },
        order:
          order === '网站名称'
            ? { name: 'ASC', id: 'ASC' }
            : order === '最近添加'
              ? { createdAt: 'DESC', id: 'ASC' }
              : { sortOrder: 'ASC', id: 'ASC' },
        take: 500,
      }),
  ),
  listPages: operation(pagePosition, (db, { position }) =>
    db.getRepository(BlogPageEntity).find({
      where: { status: 'published', ...pageFilter(position) },
      select: pageFields,
      order: { sortOrder: 'ASC', id: 'ASC' },
      take: 500,
    }),
  ),
  readPage: operation(bySlug, (db, { slug }) =>
    db
      .getRepository(BlogPageEntity)
      .findOne({ where: { slug, status: 'published' }, select: { ...pageFields, content: true } }),
  ),
  listPosts: operation(postList, listPublished),
  latestPosts: operation(empty, latestPosts),
  readPost: operation(bySlug, async (db, { slug }) => {
    const row = await publishedPosts(db).andWhere({ slug }).getOne()
    if (!row) return null
    return { ...existing((await publicSummaries(db, [row]))[0]), content: row.content }
  }),
  search: operation(search, async (db, input) => ({
    items: await publicSummaries(db, await searchRows(db, { ...input, status: 'published' })),
  })),
  archiveMonths: operation(empty, db => archiveMonths(db, archiveMonthLimit)),
  archive: operation(archive, async (db, input) => {
    const result = await archiveRows(db, input)
    const months = await archiveMonths(db)
    return {
      ...result,
      months: months.slice(0, input.monthLimit),
      years: [...new Set(months.map(row => row.year))],
      items: await publicSummaries(db, result.items),
    }
  }),
  connections: operation(
    bySlug.extend({ relatedLimit: z.int().min(1).max(20).default(6) }),
    (db, { slug, relatedLimit }) => connections(db, slug, relatedLimit),
  ),
})
declare module '@ainess/model' {
  interface ModelTypes {
    blogPublic: InferModel<typeof model>
  }
}
export default model
