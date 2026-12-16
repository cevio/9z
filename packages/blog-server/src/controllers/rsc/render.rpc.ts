import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError } from '@ainess/rpc'
import { createRscRpcMethod } from '@ainess/rsc/micro'

const renderBlock: MicroControllerModule = ctx =>
  createRscRpcMethod({
    async render({ target, input, identifierPrefix, signal }) {
      const block = ctx.blogView.latestPosts
      if (
        target.moduleId !== block.target.moduleId ||
        target.buildId !== block.target.buildId ||
        target.entryId !== block.target.entryId
      ) {
        throw new RpcError('NOT_FOUND', 'Unknown Blog homepage block')
      }
      if (input !== null) throw new RpcError('INVALID_ARGUMENT', 'Latest posts take no input')
      const posts = await ctx.models.blogPublic.latestPosts({}, { caller: null, signal })
      return block.render({ target, input: posts, context: null, identifierPrefix, signal })
    },
  })

export default renderBlock
