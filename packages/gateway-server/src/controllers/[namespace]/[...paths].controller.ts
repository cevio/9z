import type { HttpControllerModule } from '@ainess/http/controllers'
import { receiveView } from '../../http/receive-view.js'

const view: HttpControllerModule = ctx => ({ method: 'GET', middlewares: [receiveView(ctx, '/')] })

export default view
