import { adminPagePath } from '@9z/admin-shared'
import { managementPage, managementRecords } from '../../http/management.js'
import { authors } from '../../http/viewer.js'
import { blog, destination, managePath, postPath } from '../../protocol/routes.js'
import { commentAuthorName } from '../../protocol/views.js'

export default managementPage('comments', async ({ models, data, call }, ctx) => {
  const { items, item, ...page } = await managementRecords(models.blogComments, data.rawQuery, call)
  const project = await authors(ctx, item ? [...items, item] : items, call.signal)
  function present(row: (typeof items)[number]) {
    const { user, post, ...comment } = project(row)
    const href =
      post.status === 'published'
        ? postPath(post)
        : `${destination(adminPagePath(blog, managePath('posts')), { id: row.postId })}#preview`
    return {
      ...comment,
      author: { name: commentAuthorName(user), avatar: user.avatar },
      post: { title: post.title, href },
    }
  }
  return { resource: 'comments', ...page, items: items.map(present), item: item && present(item) }
})
