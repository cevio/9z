import type { HttpControllerModule } from '@ainess/http/controllers'
import { allHttpMethods } from '../../../../http/methods.js'
import { receiveMicroRequest } from '../../../../http/receive.js'
import { apiPrefix } from '../../../../http/target.js'

const hom: HttpControllerModule = ctx => allHttpMethods(receiveMicroRequest(ctx, apiPrefix))

export default hom
