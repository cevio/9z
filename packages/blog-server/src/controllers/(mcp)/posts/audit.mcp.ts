import { defineMCP } from '@9z/mcp-shared'
import { postOperationScopes } from '../../../protocol/scopes.js'
import { auditInput } from '../../../protocol/inputs.js'
import type {} from '../../../models/post.model.js'
export default defineMCP({
  kind: 'tool',
  name: 'blog_posts_audit',
  scope: postOperationScopes.audit,
  description: '检查草稿内容是否可以发布',
  input: auditInput,
  async handle(input, { ctx, caller, signal }) {
    const item = await ctx.models.blogPosts.audit(input, { caller, signal })
    return item
  },
})
