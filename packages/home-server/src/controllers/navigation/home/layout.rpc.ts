import { encodeJson } from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'
import type {} from '../../../models/home-layout.model.js'

const layout: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    if (data.byteLength !== 0) throw new RpcError('INVALID_ARGUMENT', 'Homepage layout read expects no body')
    return encodeJson(await ctx.models.homeLayout.read(null, { caller: null, signal }))
  },
})

export default layout
