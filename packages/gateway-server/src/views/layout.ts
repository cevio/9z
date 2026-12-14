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
    'div',
    { 'data-ui-theme': 'site', className: 'bg-background font-home text-foreground antialiased' },
    element('link', { rel: 'stylesheet', href: '/-/rsc/client/home.css', precedence: 'ui' }),
    element(
      'div',
      { className: 'mx-auto flex min-h-dvh w-[min(65rem,92%)] flex-col wrap-anywhere max-sm:w-[calc(100%-2.25rem)]' },
      views[0],
      element(
        'main',
        { id: 'main', tabIndex: -1, className: 'flex grow flex-col gap-10 sm:gap-12 md:pt-7 lg:gap-14' },
        ...views.slice(1, -1),
      ),
      views.at(-1),
    ),
  )
}
