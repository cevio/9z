import { decodeJson, encodeJson } from '@9z/gateway-shared'
import type { HomeLayout } from '@9z/home-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'
import type {} from '../../../models/home-layout.model.js'

const save: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    const operation = ctx.models.homeLayout.save
    let layout: HomeLayout
    try {
      layout = operation.inputSchema.parse(decodeJson(data))
    } catch (cause) {
      throw new RpcError('INVALID_ARGUMENT', 'Invalid homepage layout', { cause })
    }
    const result = await operation(layout, { caller: null, signal })
    if ('revision' in result) await ctx.homePageCache.refresh()
    return encodeJson(result)
  },
})

export default save
