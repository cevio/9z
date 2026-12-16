import { adminNavigationService } from '@9z/admin-shared'
import { loadPublishedRscProvider } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { pageErrorEntryId, rscPublicationFile, shellEntryId } from '../views/rsc-publication.js'

export const controlOverviewTitle = '后台'

const service = defineService('controlShell', {
  setup(_ctx, { signal }) {
    return loadPublishedRscProvider(rscPublicationFile, { service: adminNavigationService, signal }, entry => ({
      overview: entry(shellEntryId),
      pageError: entry(pageErrorEntryId),
    }))
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly controlShell: InferService<typeof service>
  }
}

export default service
