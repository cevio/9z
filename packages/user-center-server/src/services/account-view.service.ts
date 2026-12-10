import { fileURLToPath } from 'node:url'
import { defineService, type InferService } from '@ainess/framework'
import type { RscRenderRequest } from '@ainess/rsc'
import { loadRscRenderer } from '@ainess/rsc/modules'
import { userCenter } from '../protocol/namespace.js'
import { publicationFile, readPublication } from '../views/rsc-publication.js'

const view = defineService('userCenterView', {
  async setup(_ctx, { signal }) {
    const publication = await readPublication(signal)
    const directory = fileURLToPath(new URL(publication.directory, publicationFile))
    const renderer = await loadRscRenderer(directory, { signal })
    const { moduleId, buildId, entries } = renderer.manifest
    const entryId = 'account'
    if (moduleId !== userCenter || !entries.includes(entryId)) {
      throw new TypeError('Expected the published user center account view')
    }
    const target = { moduleId, buildId, entryId }
    return {
      target,
      render: (request: RscRenderRequest) => renderer.render(request),
    }
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly userCenterView: InferService<typeof view>
  }
}

export default view
