import { homeControllers } from '@9z/home-shared/publisher'
import { latestPostsList } from '../protocol/views.js'
import { latestPostsTitle } from '../protocol/routes.js'
import { latestPostsEntry } from '../views/rsc-publication.js'

export const home = homeControllers(
  ctx => ctx.blogView.latestPosts,
  async (ctx, id, signal) => {
    if (id !== latestPostsEntry) return null
    const posts = await ctx.models.blogPublic.latestPosts({}, { caller: null, signal })
    return { title: latestPostsTitle, data: latestPostsList(posts) }
  },
)
