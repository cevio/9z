import { gatewayViewPath, gatewayHomPath } from '@9z/gateway-shared/paths'
export const media = 'media'
export const pages = { access: '用户授权', uploads: '全部上传' }
export type Menu = keyof typeof pages
export const managementPath = (menu: Menu) => `manage/${menu}`
export const sections = { library: '媒体库', videos: '视频', photos: '图片', tags: '标签', upload: '上传' }
export type Section = keyof typeof sections
export const sectionKind = (section: Section) =>
  section === 'photos' ? 'image' : section === 'videos' ? 'video' : undefined
export const apiPath = (action: string, id?: string) =>
  gatewayHomPath(media, action) + (id ? `?id=${encodeURIComponent(id)}` : '')
export const viewPath = (...[section, tagId]: [Section] | ['tags', string]) =>
  gatewayViewPath(media, section) + (tagId ? `?id=${encodeURIComponent(tagId)}` : '')
