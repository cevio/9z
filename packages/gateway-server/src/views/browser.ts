import { hydrateRscHostPage } from '@ainess/rsc-host/browser'
import { controlLayout, homeLayout, withViewport } from './layout.js'

const home = document.querySelector('#home-navigation')
const links = Array.from(home?.querySelectorAll('a[href]') ?? []).flatMap(link => {
  const href = link.getAttribute('href')
  return href === null ? [] : [{ href, title: link.textContent }]
})

await hydrateRscHostPage({
  resolveLayout({ path, clientEntry }) {
    if (path === '/' && home) return withViewport(homeLayout(links))
    if (new URL(clientEntry, document.baseURI).searchParams.get('layout') === 'control')
      return withViewport(controlLayout)
    return withViewport()
  },
})
