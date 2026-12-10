import type { HttpControllerModule } from '@ainess/http/controllers'
import { allHttpMethods } from '../../../http/methods.js'
import { receiveMicroRequest } from '../../../http/receive.js'
import { ingressPrefix } from '../../../http/target.js'

const ingress: HttpControllerModule = ctx => allHttpMethods(receiveMicroRequest(ctx, ingressPrefix))

export default ingress
