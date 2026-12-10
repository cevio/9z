import { hydrateRscHostPage } from '@ainess/rsc-host/browser'
import { homeLayout, withViewport } from './layout.js'
import { siteLayouts } from './site-layouts.js'

const home = document.querySelector('#home-navigation')
const links = Array.from(home?.querySelectorAll('a[href]') ?? []).flatMap(link => {
  const href = link.getAttribute('href')
  return href === null ? [] : [{ href, title: link.textContent }]
})

await hydrateRscHostPage({
  resolveLayout({ path, clientEntry }) {
    if (path === '/' && home) return withViewport(homeLayout(links))
    const layout = new URL(clientEntry, document.baseURI).searchParams.get('layout')
    return withViewport(layout ? siteLayouts.get(layout) : undefined)
  },
})
