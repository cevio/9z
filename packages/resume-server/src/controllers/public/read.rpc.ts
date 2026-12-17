import { operationApi } from '../../http/api.js'
import { RpcMode } from '@ainess/rpc'
export default operationApi('public', models => models.resumes.readShare, RpcMode.ServerStream)
