import { fileURLToPath } from 'node:url'
import { adminNavigationService } from '@9z/admin-shared'
import { defineService, type InferService } from '@ainess/framework'
import type { RscRenderRequest } from '@ainess/rsc'
import { loadRscRenderer } from '@ainess/rsc/modules'
import { readRscPublication, rscPublicationFile } from '../views/rsc-publication.js'

const entryId = 'shell'
export const controlOverviewTitle = '后台管理'

const service = defineService('controlShell', {
  async setup(_ctx, { signal }) {
    const published = await readRscPublication(signal)
    const directory = fileURLToPath(new URL(published.directory, rscPublicationFile))
    const renderer = await loadRscRenderer(directory, { signal })
    const { moduleId, buildId, entries } = renderer.manifest
    if (moduleId !== adminNavigationService || !entries.includes(entryId)) {
      throw new TypeError(`Expected an RSC artifact providing ${adminNavigationService}/${entryId}`)
    }
    const target = { moduleId, buildId, entryId }
    return {
      target: () => target,
      render: (request: RscRenderRequest) => renderer.render(request),
    }
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly controlShell: InferService<typeof service>
  }
}

export default service
