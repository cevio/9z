import type { MicroControllerModule } from '@ainess/micro/controllers'
import { createRscRpcMethod } from '@ainess/rsc/micro'
import type {} from '../../services/account-view.service.js'

const render: MicroControllerModule = ctx =>
  createRscRpcMethod({
    render: request => ctx.userCenterView.render(request),
  })

export default render
