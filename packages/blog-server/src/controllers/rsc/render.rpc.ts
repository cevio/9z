import { latestPostsList } from '../../protocol/views.js'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError } from '@ainess/rpc'
import { createRscRpcMethod } from '@ainess/rsc/micro'

const renderBlock: MicroControllerModule = ctx =>
  createRscRpcMethod({
    async render({ target, input, identifierPrefix, signal }) {
      const block = ctx.blogView.latestPosts
      ctx.blogView.checkHomeTarget(target)
      if (input !== null) throw new RpcError('INVALID_ARGUMENT', 'Latest posts take no input')
      const posts = await ctx.models.blogPublic.latestPosts({}, { caller: null, signal })
      return block.render({ target, input: latestPostsList(posts), context: null, identifierPrefix, signal })
    },
  })

export default renderBlock
