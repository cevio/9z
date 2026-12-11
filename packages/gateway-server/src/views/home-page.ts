import { ButtonLink } from '@9z/ui-shared/button-link'
import { createElement as element, Fragment } from 'react'

export interface HomeLink {
  href: string
  title: string
}

export interface HomePageInput {
  title: string
  links: readonly HomeLink[]
}

export default function HomePage({ input: { title, links } }: { input: HomePageInput }) {
  return element(
    Fragment,
    null,
    element('h1', null, title),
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
  )
}
