import { createElement as element, type ReactNode } from 'react'

export interface HomeLink {
  href: string
  title: string
}

export function homeLayout(links: readonly HomeLink[]) {
  return (views: readonly ReactNode[]): ReactNode =>
    element(
      'main',
      null,
      element('h1', null, '个人网站'),
      element(
        'nav',
        { id: 'home-navigation', 'aria-label': '站点导航' },
        element(
          'ul',
          null,
          links.map(({ href, title }, index) => element('li', { key: index }, element('a', { href }, title))),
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
