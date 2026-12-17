import { gatewayHomPath, gatewayViewPath } from '@9z/gateway-shared/paths'
export const resource = 'resource'
export const pages = { groups: '大组', categories: '分类', entries: '资源' }
export type Menu = keyof typeof pages
export const managementPath = (menu: Menu) => `manage/directory/${menu}`
export const apiPath = (path: string) => gatewayHomPath(resource, path)

export const searchLimit = 80
export function resourceSearch(text: string) {
  return text
    .trim()
    .slice(0, searchLimit)
    .replace(/\p{Cs}$/u, '')
}

export function projectPath(project: string, query = ''): string {
  const path = gatewayViewPath(resource, `view/${encodeURIComponent(project)}`)
  return query ? `${path}?q=${encodeURIComponent(query)}` : path
}
export function categoryPath(
  project: string,
  category: string,
  options: { page?: number; size?: number; query?: string } = {},
): string {
  const query = new URLSearchParams({ page: String(options.page ?? 1), size: String(options.size ?? 20) })
  if (options.query) query.set('q', options.query)
  return `${projectPath(project)}/${encodeURIComponent(category)}?${query}`
}
