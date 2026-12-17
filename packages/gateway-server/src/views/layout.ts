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
    element(
      'div',
      {
        className:
          '@container/page mx-auto box-border flex min-h-dvh w-[calc(100%-2.75rem)] max-w-[60rem] min-w-0 flex-col wrap-anywhere sm:w-[88%]',
      },
      views[0],
      element(
        'main',
        {
          id: 'main',
          tabIndex: -1,
          className:
            'flex min-w-0 grow flex-col @max-[35rem]/page:gap-8 @max-[35rem]/page:pt-8 @min-[35rem]/page:gap-9 @min-[35rem]/page:pt-12',
        },
        ...views.slice(1, -1).map(view =>
          element(
            'div',
            {
              className:
                'min-w-0 border-0 border-solid border-border empty:hidden [div:not(:empty)~&]:border-t! [div:not(:empty)~&]:pt-8 @min-[35rem]/page:[div:not(:empty)~&]:pt-9',
            },
            view,
          ),
        ),
      ),
      views.at(-1),
    ),
  )
}
