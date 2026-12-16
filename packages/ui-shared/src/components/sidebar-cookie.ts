export const SIDEBAR_COOKIE_NAME = 'sidebar_state'

export function readSidebarOpen(cookie: string): boolean {
  return !cookie.split(';').some(item => item.trim() === `${SIDEBAR_COOKIE_NAME}=false`)
}
