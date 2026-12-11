import { hydrateRscHostPage } from '@ainess/rsc-host/browser'
import { homeLayout, withViewport } from './layout.js'

await hydrateRscHostPage({
  resolveLayout({ path }) {
    return withViewport(path === '/' ? homeLayout : undefined)
  },
})
