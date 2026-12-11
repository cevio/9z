import { createElement as element, Fragment, type ReactNode } from 'react'

export function withViewport(layout?: (views: readonly ReactNode[]) => ReactNode) {
  return (views: readonly ReactNode[]): ReactNode =>
    element(
      Fragment,
      null,
      element('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }),
      layout ? layout(views) : views,
    )
}

export function homeLayout(views: readonly ReactNode[]): ReactNode {
  return element(
    'main',
    { 'data-ui-theme': 'site', className: 'text-foreground' },
    element('link', { rel: 'stylesheet', href: '/-/rsc/client/home.css', precedence: 'ui' }),
    ...views,
  )
}
