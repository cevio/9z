import { gatewayIngressPrefix } from '@9z/gateway-shared/paths'
import { hydrateRscHostPage } from '@ainess/rsc-host/browser'
import { homeLayout, withPageMetadata } from './layout.js'

let pending: { controller: AbortController; receivedPage: boolean } | undefined

// The host writes its own head before React streams the metadata ahead of the page root.
const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
if (icon) document.head.append(icon)

const root = await hydrateRscHostPage({
  resolveLayout({ path }) {
    if (pending) pending.receivedPage = true
    return withPageMetadata(icon?.href, path === '/' ? homeLayout : undefined)
  },
})

let displayed = location.pathname + location.search

async function navigate(url: URL, mode: 'push' | 'pop') {
  pending?.controller.abort()
  const path = url.pathname + url.search
  if (mode === 'pop' && path === displayed) return

  const controller = new AbortController()
  const navigation = { controller, receivedPage: false }
  pending = navigation
  try {
    await root.navigate(url, { signal: controller.signal })
  } catch {
    // A versioned asset can disappear after Flight metadata arrives. Leave the current document intact.
    if (controller.signal.aborted || navigation.receivedPage) return
    // The browser follows HTTP redirects and renders non-Flight error responses.
    if (mode === 'push') location.assign(url)
    else location.reload()
    return
  } finally {
    if (pending === navigation) pending = undefined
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
window.addEventListener('pagehide', () => pending?.controller.abort())
