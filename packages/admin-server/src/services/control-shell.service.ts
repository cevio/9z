import { adminNavigationService } from '@9z/admin-shared'
import { loadPublishedRscEntry } from '@9z/rsc-shared'
import { defineService, type InferService } from '@ainess/framework'
import { rscPublicationFile, shellEntryId } from '../views/rsc-publication.js'

export const controlOverviewTitle = '后台管理'

const service = defineService('controlShell', {
  async setup(_ctx, { signal }) {
    const { target, render } = await loadPublishedRscEntry(rscPublicationFile, {
      service: adminNavigationService,
      entryId: shellEntryId,
      signal,
    })
    return { target: () => target, render }
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly controlShell: InferService<typeof service>
  }
}

export default service
