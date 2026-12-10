import { loadPublishedRscEntry } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { authCenter } from '@9z/auth-center-shared'
import { continuationEntryId, publicationFile } from '../views/rsc-publication.js'

const continuationView = defineService('continuationView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscEntry(publicationFile, { service: authCenter, entryId: continuationEntryId, signal })
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly continuationView: InferService<typeof continuationView>
  }
}

export default continuationView
