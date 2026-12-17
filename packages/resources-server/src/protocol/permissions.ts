import type { Menu } from './routes.js'

export const permissionKeys = ['read', 'settings', 'category', 'edit', 'toggle', 'delete'] as const
export type Permission = (typeof permissionKeys)[number]
export const permissions: Record<Permission, string> = {
  read: '查看',
  settings: '设置',
  category: '分类',
  edit: '资源编辑',
  toggle: '启停',
  delete: '删除',
}
const editors: Record<Menu, Permission> = { groups: 'settings', categories: 'category', entries: 'edit' }
export function canEdit(grants: readonly Permission[], menu: Menu, enabled: boolean) {
  return grants.includes(editors[menu]) && (!enabled || grants.includes('toggle'))
}
export function canDelete(grants: readonly Permission[], enabled: boolean) {
  return grants.includes('delete') && (!enabled || grants.includes('toggle'))
}
