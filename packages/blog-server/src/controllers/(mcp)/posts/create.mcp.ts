import { postChangeResult } from '../../../protocol/posts.js'
import { defineMCP } from '@9z/mcp-shared'
import { postOperationScopes } from '../../../protocol/scopes.js'
import { postInput } from '../../../protocol/inputs.js'
import type {} from '../../../models/post.model.js'
export default defineMCP({
  kind: 'tool',
  name: 'blog_posts_create',
  scope: postOperationScopes.create,
  description: '创建草稿',
  input: postInput,
  async handle(input, { ctx, caller, signal }) {
    const item = await ctx.models.blogPosts.create(input, { caller, signal })
    return postChangeResult(item)
  },
})
