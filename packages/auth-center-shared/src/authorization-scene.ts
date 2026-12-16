export enum AuthorizationScene {
  Web = 'web',
  MCP = 'mcp',
}

export const authCenter = 'auth-center'
export const authStartPath = `/${authCenter}/start`
export const authContinuePath = `/${authCenter}/continue`
export const authLogoutOperation = 'logout'
export const loginChallengePattern = /^[A-Za-z0-9_-]{43}$/u

export function authStartLocation(scene: AuthorizationScene, returnTo?: string) {
  const query = new URLSearchParams({ scene })
  if (returnTo && returnTo !== '/') query.set('returnTo', returnTo)
  return `${authStartPath}?${query}`
}

export function authContinueLocation(returnTo = '/') {
  return !returnTo || returnTo === '/' ? authContinuePath : `${authContinuePath}?${new URLSearchParams({ returnTo })}`
}
export function mcpLocation(step: 'start' | 'continue', request: string) {
  return `/${authCenter}/${step}?${new URLSearchParams({ scene: AuthorizationScene.MCP, request })}`
}
