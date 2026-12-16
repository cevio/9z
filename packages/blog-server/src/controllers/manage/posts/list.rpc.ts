import { RpcMode } from '@ainess/rpc'
import { managementApi, result } from '../../../http/api.js'
import { postListResult } from '../../../protocol/posts.js'
import { postOperationScopes } from '../../../protocol/scopes.js'

export default managementApi(
  models => models.blogPosts.list,
  item => result(postListResult(item)),
  { scope: postOperationScopes.list, mode: RpcMode.ServerStream },
)
