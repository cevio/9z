import { loadPublishedRscProvider } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { userCenter } from '@9z/user-center-shared'
import { accountEntryId, adminUsersEntryId, publicationFile } from '../views/rsc-publication.js'

const view = defineService('userCenterView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscProvider(publicationFile, { service: userCenter, signal }, entry => ({
      account: entry(accountEntryId),
      adminUsers: entry(adminUsersEntryId),
    }))
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly userCenterView: InferService<typeof view>
  }
}

export default view
