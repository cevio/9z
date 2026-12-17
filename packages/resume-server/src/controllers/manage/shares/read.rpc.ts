import { api } from '../../../http/api.js'
import { RpcMode } from '@ainess/rpc'
import { adminDetail } from '../../../http/management.js'
export default api('admin', (call, body) => adminDetail(call, body, true), RpcMode.ServerStream)
