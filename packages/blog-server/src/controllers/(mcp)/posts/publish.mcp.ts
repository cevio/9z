import { postChangeResult } from '../../../protocol/posts.js'
import { defineMCP } from '@9z/mcp-shared'
import { postOperationScopes } from '../../../protocol/scopes.js'
import { byId } from '../../../protocol/inputs.js'
import type {} from '../../../models/post.model.js'
export default defineMCP({
  kind: 'tool',
  name: 'blog_posts_publish',
  scope: postOperationScopes.publish,
  description: '发布文章',
  input: byId,
  async handle(input, { ctx, caller, signal }) {
    const item = await ctx.models.blogPosts.publish(input, { caller, signal })
    return postChangeResult(item)
  },
})
