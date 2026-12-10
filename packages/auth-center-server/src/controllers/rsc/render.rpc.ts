import type { MicroControllerModule } from '@ainess/micro/controllers'
import { createRscRpcMethod } from '@ainess/rsc/micro'
import type {} from '../../services/continuation-view.service.js'

const render: MicroControllerModule = ctx =>
  createRscRpcMethod({ render: request => ctx.continuationView.render(request) })

export default render
