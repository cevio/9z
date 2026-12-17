import { loadPublishedRscProvider } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { resource } from '../protocol/routes.js'
import { resourceEntry, managementEntry, publicationFile, homeEntry } from '../views/rsc-publication.js'
const view = defineService('resourceView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscProvider(publicationFile, { service: resource, signal }, entry => ({
      directory: entry(resourceEntry),
      management: entry(managementEntry),
      home: entry(homeEntry),
    }))
  },
})
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly resourceView: InferService<typeof view>
  }
}
export default view
