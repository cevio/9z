import { loadPublishedRscProvider } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { media } from '../protocol/routes.js'
import { mediaEntry, managementEntry, publicationFile } from '../views/rsc-publication.js'
const view = defineService('mediaView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscProvider(publicationFile, { service: media, signal }, entry => ({
      library: entry(mediaEntry),
      management: entry(managementEntry),
    }))
  },
})
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly mediaView: InferService<typeof view>
  }
}
export default view
