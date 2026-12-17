import { gatewayHomPath, gatewayViewPath } from '@9z/gateway-shared/paths'
export const resume = 'resume'
export const pages = { list: '列表', shares: '分享' }
export type Menu = keyof typeof pages
export const managementPath = (menu: Menu) => `manage/${menu}`
export const pagePath = (path: string) => gatewayViewPath(resume, path)
export const apiPath = (path: string) => gatewayHomPath(resume, path)
export const sharePath = (code: string) => pagePath(`view/${code}`)
