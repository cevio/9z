import { loadPublishedRscProvider } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { authCenter } from '@9z/auth-center-shared'
import { continuationEntryId, publicationFile } from '../views/rsc-publication.js'

const continuationView = defineService('continuationView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscProvider(publicationFile, { service: authCenter, signal }, entry =>
      entry(continuationEntryId),
    )
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly continuationView: InferService<typeof continuationView>
  }
}

export default continuationView
