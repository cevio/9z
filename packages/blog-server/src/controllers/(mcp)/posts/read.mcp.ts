import { defineMCP } from '@9z/mcp-shared'
import { postReadResult } from '../../../protocol/posts.js'
import { postOperationScopes } from '../../../protocol/scopes.js'
import { byId } from '../../../protocol/inputs.js'
import type {} from '../../../models/post.model.js'
export default defineMCP({
  kind: 'tool',
  name: 'blog_posts_read',
  scope: postOperationScopes.read,
  description: '按文章 id 读取详情和完整 Markdown 正文，包括有权访问的草稿',
  input: byId,
  async handle(input, { ctx, caller, signal }) {
    return postReadResult(await ctx.models.blogPosts.read(input, { caller, signal }))
  },
})
