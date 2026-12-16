import { createElement as element, Fragment, type ReactNode } from 'react'

export function withPageMetadata(iconHref: string | undefined, layout?: (views: readonly ReactNode[]) => ReactNode) {
  return (views: readonly ReactNode[]): ReactNode =>
    element(
      Fragment,
      null,
      element('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }),
      iconHref && element('link', { rel: 'icon', type: 'image/svg+xml', href: iconHref }),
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
      {
        className:
          'mx-auto box-border flex min-h-dvh w-[calc(100%-2.75rem)] max-w-[60rem] min-w-0 flex-col wrap-anywhere sm:w-[88%]',
      },
      views[0],
      element(
        'main',
        { id: 'main', tabIndex: -1, className: 'flex min-w-0 grow flex-col gap-7 pt-8 sm:gap-9 sm:pt-12 lg:pt-10' },
        ...views.slice(1, -1).map(view =>
          element(
            'div',
            {
              className:
                'min-w-0 border-0 border-solid border-border not-first:border-t not-first:pt-7 sm:not-first:pt-9',
            },
            view,
          ),
        ),
      ),
      views.at(-1),
    ),
  )
}
