import { configsService } from '@9z/configs-shared'
import { loadPublishedRscProvider } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { publicationFile, settingsEntry } from '../views/rsc-publication.js'
const view = defineService('configsView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscProvider(publicationFile, { service: configsService, signal }, entry => ({
      settings: entry(settingsEntry),
    }))
  },
})
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly configsView: InferService<typeof view>
  }
}
export default view
