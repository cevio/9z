import { adminNavigationService } from '@9z/admin-shared'
import { loadPublishedRscEntries } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { pageErrorEntryId, rscPublicationFile, shellEntryId } from '../views/rsc-publication.js'

export const controlOverviewTitle = '后台管理'

const service = defineService('controlShell', {
  async setup(_ctx, { signal }) {
    const entry = await loadPublishedRscEntries(rscPublicationFile, { service: adminNavigationService, signal })
    return { overview: entry(shellEntryId), pageError: entry(pageErrorEntryId) }
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly controlShell: InferService<typeof service>
  }
}

export default service
