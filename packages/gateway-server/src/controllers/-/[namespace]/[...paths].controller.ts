import type { HttpControllerModule } from '@ainess/http/controllers'
import { allHttpMethods } from '../../../http/methods.js'
import { receiveMicroRequest } from '../../../http/receive.js'
const ingress: HttpControllerModule = ctx => allHttpMethods(receiveMicroRequest(ctx))

export default ingress
