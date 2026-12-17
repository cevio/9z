import { loadPublishedRscProvider } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { resume } from '../protocol/routes.js'
import { resumeEntry, publicationFile } from '../views/rsc-publication.js'
const view = defineService('resumeView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscProvider(publicationFile, { service: resume, signal }, entry => entry(resumeEntry))
  },
})
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly resumeView: InferService<typeof view>
  }
}
export default view
