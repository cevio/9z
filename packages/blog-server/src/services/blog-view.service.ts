import type { ViewTarget } from '@9z/gateway-shared'
import { RpcError } from '@ainess/rpc'
import { loadPublishedRscProvider } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { blog } from '../protocol/routes.js'
import { latestPostsEntry, linesEntry, manageEntry, publicationFile } from '../views/rsc-publication.js'

const view = defineService('blogView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscProvider(publicationFile, { service: blog, signal }, entry => {
      const latestPosts = entry(latestPostsEntry)
      const expected = latestPosts.target
      return {
        lines: entry(linesEntry),
        manage: entry(manageEntry),
        latestPosts,
        checkHomeTarget(target: ViewTarget) {
          if (
            target.moduleId !== expected.moduleId ||
            target.buildId !== expected.buildId ||
            target.entryId !== expected.entryId
          )
            throw new RpcError('NOT_FOUND', 'Unknown Blog homepage block')
        },
      }
    })
  },
})
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly blogView: InferService<typeof view>
  }
}
export default view
