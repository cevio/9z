import { postChangeResult } from '../../../protocol/posts.js'
import { defineMCP } from '@9z/mcp-shared'
import { postOperationScopes } from '../../../protocol/scopes.js'
import { updatePost } from '../../../protocol/inputs.js'
import type {} from '../../../models/post.model.js'
export default defineMCP({
  kind: 'tool',
  name: 'blog_posts_update',
  scope: postOperationScopes.update,
  description: '修改草稿',
  input: updatePost,
  async handle(input, { ctx, caller, signal }) {
    const item = await ctx.models.blogPosts.update(input, { caller, signal })
    return postChangeResult(item)
  },
})
