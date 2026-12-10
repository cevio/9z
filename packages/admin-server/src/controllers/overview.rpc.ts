import { definePublicHOMController, encodeViewResolution } from '@9z/gateway-shared'
import { RpcMode } from '@ainess/rpc'
import { controlOverviewTitle } from '../services/control-shell.service.js'

export default definePublicHOMController(
  ctx => ({
    mode: RpcMode.Unary,
    handle() {
      return encodeViewResolution({
        status: 200,
        title: controlOverviewTitle,
        slots: [{ target: ctx.controlShell.target() }],
      })
    },
  }),
  'view',
)
