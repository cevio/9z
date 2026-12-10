import { fileURLToPath } from 'node:url'
import { defineService, type InferService } from '@ainess/framework'
import type { RscRenderRequest } from '@ainess/rsc'
import { loadRscRenderer } from '@ainess/rsc/modules'
import { authCenter } from '../protocol/authorization-protocol.js'
import { continuationEntryId, publicationFile, readPublication } from '../views/rsc-publication.js'

const continuationView = defineService('continuationView', {
  async setup(_ctx, { signal }) {
    const publication = await readPublication(signal)
    const directory = fileURLToPath(new URL(publication.directory, publicationFile))
    const renderer = await loadRscRenderer(directory, { signal })
    const { moduleId, buildId, entries } = renderer.manifest
    if (moduleId !== authCenter || !entries.includes(continuationEntryId)) {
      throw new TypeError('Expected the published authorization continuation view')
    }
    return {
      target: { moduleId, buildId, entryId: continuationEntryId },
      render: (request: RscRenderRequest) => renderer.render(request),
    }
  },
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly continuationView: InferService<typeof continuationView>
  }
}

export default continuationView
