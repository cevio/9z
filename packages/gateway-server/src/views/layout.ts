import { ButtonLink } from '@9z/ui-shared/button-link'
import { createElement as element, Fragment, type ReactNode } from 'react'

export interface HomeLink {
  href: string
  title: string
}

export function withViewport(layout?: (views: readonly ReactNode[]) => ReactNode) {
  return (views: readonly ReactNode[]): ReactNode =>
    element(
      Fragment,
      null,
      element('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }),
      layout ? layout(views) : views,
    )
}

export function homeLayout(links: readonly HomeLink[]) {
  return (views: readonly ReactNode[]): ReactNode =>
    element(
      'main',
      { 'data-ui-theme': 'site', className: 'text-foreground' },
      element('link', { rel: 'stylesheet', href: '/-/rsc/client/home.css', precedence: 'ui' }),
      element('h1', null, '个人网站'),
      element(
        'nav',
        { id: 'home-navigation', 'aria-label': '站点导航' },
        element(
          'ul',
          { className: 'flex list-none flex-wrap gap-2 p-0' },
          links.map(({ href, title }, index) =>
            element('li', { key: index }, element(ButtonLink, { href, variant: 'link' }, title)),
          ),
        ),
      ),
      ...views,
    )
}

export function controlLayout(views: readonly ReactNode[]): ReactNode {
  return element(
    'div',
    { 'data-site-layout': 'control' },
    element('aside', null, views[0]),
    element('main', null, ...views.slice(1)),
  )
}
