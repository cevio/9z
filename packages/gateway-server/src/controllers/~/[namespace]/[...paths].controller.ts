import type { HttpControllerModule } from '@ainess/http/controllers'
import { receiveView } from '../../../http/receive-view.js'
import { alternateViewPrefix } from '../../../http/target.js'

const view: HttpControllerModule = ctx => ({ method: 'GET', middlewares: [receiveView(ctx, alternateViewPrefix)] })

export default view
