import { adminNavigationService, type AdminNavigation } from '@9z/admin-shared'

export interface NavigationLink {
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
