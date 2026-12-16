import { postOperationScopes } from '../../../protocol/scopes.js'
import { managementApi, changed } from '../../../http/api.js'

export default managementApi(models => models.blogPosts.update, changed, {
  scope: postOperationScopes.update,
  body: 'markdown',
})
