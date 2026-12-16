import { decodeJson } from '@9z/gateway-shared/protocol'
import { scopeCatalog } from '@9z/user-center-shared/scopes'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode } from '@ainess/rpc'
import type {} from '../../services/scope-directory.service.js'
const controller: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    await ctx.scopeDirectory.publish(scopeCatalog.parse(decodeJson(data)), signal)
    return new Uint8Array()
  },
})
export default controller
