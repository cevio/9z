import { createElement as h } from 'react'
import ControlNavigation from './control-navigation.js'
import type { NavigationLink } from './navigation-links.js'

export default function ControlShell({ input }: { input: { navigation: NavigationLink[] } }) {
  return h(
    'aside',
    { 'data-ui-theme': 'site', className: 'grid gap-6 font-sans text-sm text-foreground' },
    h('h1', { key: 'title', className: 'm-0 text-lg font-semibold tracking-tight' }, '控制台'),
    h(ControlNavigation, { key: 'navigation', links: input.navigation }),
  )
}
