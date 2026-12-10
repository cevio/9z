import { loadPublishedRscEntry } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { userCenter } from '@9z/user-center-shared'
import { accountEntryId, publicationFile } from '../views/rsc-publication.js'

const view = defineService('userCenterView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscEntry(publicationFile, { service: userCenter, entryId: accountEntryId, signal })
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly userCenterView: InferService<typeof view>
  }
}

export default view
