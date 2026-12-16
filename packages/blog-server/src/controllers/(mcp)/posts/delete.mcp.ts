import { defineMCP } from '@9z/mcp-shared'
import { postOperationScopes } from '../../../protocol/scopes.js'
import { byId } from '../../../protocol/inputs.js'
import type {} from '../../../models/post.model.js'
export default defineMCP({
  kind: 'tool',
  name: 'blog_posts_delete',
  scope: postOperationScopes.delete,
  description: '删除未发布或已归档的文章',
  input: byId,
  async handle(input, { ctx, caller, signal }) {
    const item = await ctx.models.blogPosts.delete(input, { caller, signal })
    return item
  },
})
