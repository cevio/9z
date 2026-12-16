import { decodeJson, encodeJson } from '@9z/gateway-shared'
import { homePreviewRequest } from '@9z/home-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'
import { latestPostsList } from '../../../protocol/views.js'
import { latestPostsEntry } from '../../../views/rsc-publication.js'

const preview: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    let request: ReturnType<typeof homePreviewRequest.parse>
    try {
      request = homePreviewRequest.parse(decodeJson(data))
    } catch (cause) {
      throw new RpcError('INVALID_ARGUMENT', 'Invalid preview request', { cause })
    }
    if (request.id !== latestPostsEntry) throw new RpcError('NOT_FOUND', 'Unknown Blog homepage block')
    ctx.blogView.checkHomeTarget(request.target)
    const posts = await ctx.models.blogPublic.latestPosts({}, { caller: null, signal })
    return encodeJson(latestPostsList(posts))
  },
})
export default preview
