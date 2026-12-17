import { loadPublishedRscProvider } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { blog } from '../protocol/routes.js'
import { latestPostsEntry, linesEntry, manageEntry, publicationFile } from '../views/rsc-publication.js'

const view = defineService('blogView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscProvider(publicationFile, { service: blog, signal }, entry => ({
      lines: entry(linesEntry),
      manage: entry(manageEntry),
      latestPosts: entry(latestPostsEntry),
    }))
  },
})
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly blogView: InferService<typeof view>
  }
}
export default view
