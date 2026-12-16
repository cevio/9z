import { encodeJson } from '@9z/gateway-shared/protocol'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode } from '@ainess/rpc'
import { catalog } from '../../protocol/scopes.js'

const controller: MicroControllerModule = () => ({ mode: RpcMode.Unary, handle: () => encodeJson(catalog) })
export default controller
