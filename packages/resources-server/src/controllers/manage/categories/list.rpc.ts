import { RpcMode } from '@ainess/rpc'
import { operationApi } from '../../../http/api.js'
export default operationApi(model => model.listCategories, RpcMode.ServerStream)
