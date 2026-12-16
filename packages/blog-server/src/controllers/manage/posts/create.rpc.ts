import { postOperationScopes } from '../../../protocol/scopes.js'
import { managementApi, created } from '../../../http/api.js'

export default managementApi(models => models.blogPosts.create, created, {
  scope: postOperationScopes.create,
  body: 'markdown',
})
