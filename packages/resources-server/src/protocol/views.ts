import type { ControlShellProps } from '@9z/admin-server/layout'
import type { SiteInfo } from '@9z/home-shared/site'
import type { Menu } from './routes.js'
import type { Permission } from './permissions.js'
import type { ResourceProject, ResourceCategory, ResourceEntry } from './schema.js'

export type PublicEntry = Pick<ResourceEntry, 'id' | 'categoryId' | 'title' | 'description' | 'badge' | 'coverUrl'> & {
  linkCount: number
  direct?: Pick<ResourceEntry['links'][number], 'label' | 'url'>
}
type Directory = { project: ResourceProject; query: string }
type Section = { category: ResourceCategory; items: PublicEntry[]; total: number }
export type DirectoryPage =
  | { status: 'project'; data: Directory & { sections: Section[] } }
  | { status: 'category'; data: Directory & Section & { categories: ResourceCategory[]; page: number; size: number } }
export type ResourcesInitial = { status: 'missing' } | { status: 'unavailable' } | (DirectoryPage & { site: SiteInfo })

export type Group = ResourceProject & { permissions: readonly Permission[] }
export type Row = ResourceProject | ResourceCategory | ResourceEntry
export type List<T> = { page: number; size: number; items: T[]; total: number }
export type DirectoryData = {
  menu: Menu
  superAdmin: boolean
  groups: Group[]
  projectId?: string
  categories: ResourceCategory[]
  categoryId?: string
  query: string
  list: List<Row>
  target: string
}
export type ManagementInput = { shell: ControlShellProps; directory: DirectoryData }
export type Member = { userId: string; nickname?: string | null; email?: string; permissions: Permission[] }
