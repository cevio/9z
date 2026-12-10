import { adminNavigationService } from '@9z/admin-shared'
import { decodeViewRequest, encodeViewResolution } from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'
import { controlOverviewTitle } from '../services/control-shell.service.js'

const overview: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  handle({ data }) {
    try {
      decodeViewRequest(data)
    } catch (cause) {
      throw new RpcError('INVALID_ARGUMENT', 'Invalid control overview request', { cause })
    }
    return encodeViewResolution({
      status: 200,
      layout: 'control',
      title: controlOverviewTitle,
      slots: [{ target: ctx.controlShell.target(), service: adminNavigationService }],
    })
  },
})

export default overview
