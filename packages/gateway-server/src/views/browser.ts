import { hydrateRscHostPage } from '@ainess/rsc-host/browser'
import { homeLayout, withViewport } from './layout.js'
import { siteLayouts } from './site-layouts.js'

await hydrateRscHostPage({
  resolveLayout({ path, clientEntry }) {
    if (path === '/') return withViewport(homeLayout)
    const layout = new URL(clientEntry, document.baseURI).searchParams.get('layout')
    return withViewport(layout ? siteLayouts.get(layout) : undefined)
  },
})
