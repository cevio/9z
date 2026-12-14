import { gatewayIngressPrefix } from '@9z/gateway-shared/paths'
import { hydrateRscHostPage } from '@ainess/rsc-host/browser'
import { homeLayout, withViewport } from './layout.js'

const root = await hydrateRscHostPage({
  resolveLayout({ path }) {
    return withViewport(path === '/' ? homeLayout : undefined)
  },
})

let displayed = location.pathname + location.search
let pending: AbortController | undefined

async function navigate(url: URL, mode: 'push' | 'pop') {
  pending?.abort()
  const path = url.pathname + url.search
  if (mode === 'pop' && path === displayed) return

  const controller = new AbortController()
  pending = controller
  try {
    await root.navigate(url, { signal: controller.signal })
  } catch {
    if (controller.signal.aborted) return
    // The browser follows HTTP redirects and renders non-Flight error responses.
    if (mode === 'push') location.assign(url)
    else location.reload()
    return
  }

  displayed = path
  if (mode === 'push') {
    if (url.href !== location.href) history.pushState(null, '', url)
    window.scrollTo(0, 0)
  }
}

document.addEventListener('click', event => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return
  }
  if (!(event.target instanceof Element)) return
  const link = event.target.closest('a[href]:not([target], [download], [rel~="external"])')
  if (!(link instanceof HTMLAnchorElement) || link.origin !== location.origin || link.href.includes('#')) return
  const { pathname } = link
  if (pathname.startsWith(gatewayIngressPrefix) || pathname.startsWith('/~/')) return
  if (pathname !== '/' && !/^\/[^/]+\/.+/u.test(pathname)) return

  event.preventDefault()
  void navigate(new URL(link.href), 'push')
})

window.addEventListener('popstate', () => void navigate(new URL(location.href), 'pop'))
window.addEventListener('pagehide', () => pending?.abort())
