import { loadPublishedRscEntry } from '@9z/rsc-shared'
import { userCenter } from '@9z/user-center-shared'
import { defineService, type InferService } from '@ainess/framework'
import { adminUsersEntryId, publicationFile } from '../views/rsc-publication.js'

const view = defineService('userCenterAdminUsersView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscEntry(publicationFile, { service: userCenter, entryId: adminUsersEntryId, signal })
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly userCenterAdminUsersView: InferService<typeof view>
  }
}

export default view
