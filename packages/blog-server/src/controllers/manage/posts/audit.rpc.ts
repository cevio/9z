import { postOperationScopes } from '../../../protocol/scopes.js'
import { managementApi, result } from '../../../http/api.js'

export default managementApi(models => models.blogPosts.audit, result, {
  scope: postOperationScopes.audit,
  body: 'markdown',
})
