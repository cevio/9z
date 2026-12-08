import type { HttpControllerModule } from '@ainess/http/controllers'
import { allHttpMethods } from '../../../../http/methods.js'
import { receiveMicroRequest } from '../../../../http/receive.js'
import { uploadPrefix } from '../../../../http/target.js'

const upload: HttpControllerModule = ctx => allHttpMethods(receiveMicroRequest(ctx, uploadPrefix))

export default upload
