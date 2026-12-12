import { loadPublishedRscEntries } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { userCenter } from '@9z/user-center-shared'
import { accountEntryId, adminUsersEntryId, publicationFile } from '../views/rsc-publication.js'

const view = defineService('userCenterView', {
  async setup(_ctx, { signal }) {
    const entry = await loadPublishedRscEntries(publicationFile, { service: userCenter, signal })
    return { account: entry(accountEntryId), adminUsers: entry(adminUsersEntryId) }
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly userCenterView: InferService<typeof view>
  }
}

export default view
