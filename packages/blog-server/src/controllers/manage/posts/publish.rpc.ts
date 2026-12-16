import { postOperationScopes } from '../../../protocol/scopes.js'
import { managementApi, changed } from '../../../http/api.js'

export default managementApi(models => models.blogPosts.publish, changed, { scope: postOperationScopes.publish })
