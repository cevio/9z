import { adminNavigationService, type AdminNavigation } from '@9z/admin-shared'
import { createElement as h } from 'react'

interface NavigationLink {
  id: string
  title: string
  href: string
  group: string
}

export function controlNavigationLinks(snapshots: AdminNavigation[]) {
  return snapshots
    .flatMap(({ namespace, entries }) =>
      entries
        .filter(entry => entry.path !== '')
        .map(entry => ({
          id: `${namespace}/${entry.id}`,
          title: entry.title,
          group: entry.group ?? namespace,
          href: `/${adminNavigationService}/${namespace}/${entry.path}`,
          order: entry.order ?? 0,
        })),
    )
    .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id, 'en'))
}

export default function ControlShell({ input }: { input: { navigation: NavigationLink[] } }) {
  const groups = new Map<string, NavigationLink[]>()
  for (const link of input.navigation) {
    const group = groups.get(link.group)
    if (group) group.push(link)
    else groups.set(link.group, [link])
  }
  const navigation = [...groups].map(([group, links]) =>
    h(
      'section',
      { key: group },
      h('h2', null, group),
      h('ul', null, ...links.map(link => h('li', { key: link.id }, h('a', { href: link.href }, link.title)))),
    ),
  )
  return h(
    'aside',
    null,
    h('h1', { key: 'title' }, '控制台'),
    h('nav', { key: 'navigation', 'aria-label': '控制台' }, ...navigation),
  )
}
