import { defineMCP } from '@9z/mcp-shared'
import { postListResult } from '../../../protocol/posts.js'
import { postOperationScopes } from '../../../protocol/scopes.js'
import { managedPostList } from '../../../protocol/inputs.js'
import type {} from '../../../models/post.model.js'
export default defineMCP({
  kind: 'tool',
  name: 'blog_posts_list',
  scope: postOperationScopes.list,
  description: '按状态和分类分页查看文章摘要，使用 nextCursor 续页，按 id 调用 blog_posts_read 读取正文',
  input: managedPostList,
  async handle(input, { ctx, caller, signal }) {
    return postListResult(await ctx.models.blogPosts.list(input, { caller, signal }))
  },
})
