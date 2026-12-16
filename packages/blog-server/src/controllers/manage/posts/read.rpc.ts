import { RpcMode } from '@ainess/rpc'
import { managementApi, result } from '../../../http/api.js'
import { postReadResult } from '../../../protocol/posts.js'
import { postOperationScopes } from '../../../protocol/scopes.js'

export default managementApi(
  models => models.blogPosts.read,
  item => result(postReadResult(item)),
  { scope: postOperationScopes.read, mode: RpcMode.ServerStream },
)
