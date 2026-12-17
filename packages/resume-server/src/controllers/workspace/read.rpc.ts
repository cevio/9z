import { operationApi } from '../../http/api.js'
import { RpcMode } from '@ainess/rpc'
export default operationApi('owner', models => models.resumes.read, RpcMode.ServerStream)
