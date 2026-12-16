import { postOperationScopes } from '../../../protocol/scopes.js'
import { managementApi, result } from '../../../http/api.js'

export default managementApi(models => models.blogPosts.delete, result, { scope: postOperationScopes.delete })
