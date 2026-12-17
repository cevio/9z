import { api } from '../../../http/api.js'
import { RpcMode } from '@ainess/rpc'
import { adminList } from '../../../http/management.js'
export default api('admin', (call, body) => adminList(call, body, true), RpcMode.ServerStream)
