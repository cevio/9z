import {
  type AdminNavigation,
  type AdminNavigationEntry,
  type AdminNavigationLink,
  adminPagePath,
} from '@9z/admin-shared'

interface NavigationItem {
  id: string
  title: string
  order: number
}

interface NavigationLink extends NavigationItem {
  href: string
}

interface NavigationGroup extends NavigationItem {
  children: NavigationLink[]
}

export type NavigationEntry = (NavigationLink | NavigationGroup) & Pick<AdminNavigationEntry, 'icon'>

function navigationOrder(left: NavigationItem, right: NavigationItem) {
  return left.order - right.order || left.id.localeCompare(right.id, 'en')
}

function navigationItem(namespace: string, { id, title, order = 0 }: AdminNavigationEntry): NavigationItem {
  return { id: `${namespace}/${id}`, title, order }
}

function navigationLink(namespace: string, link: AdminNavigationLink): NavigationLink {
  return { ...navigationItem(namespace, link), href: adminPagePath(namespace, link.path) }
}

export function controlNavigationEntries(snapshots: readonly AdminNavigation[]): NavigationEntry[] {
  return snapshots
    .flatMap(({ namespace, entries }) =>
      entries.map(entry => ({
        icon: entry.icon,
        ...('children' in entry
          ? {
              ...navigationItem(namespace, entry),
              children: entry.children.map(link => navigationLink(namespace, link)).sort(navigationOrder),
            }
          : navigationLink(namespace, entry)),
      })),
    )
    .sort(navigationOrder)
}
