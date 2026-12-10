export enum AuthorizationScene {
  Web = 'web',
}

export const authStartPath = '/auth-center/start'
export const loginChallengePattern = /^[A-Za-z0-9_-]{43}$/u

export function authStartLocation(scene: AuthorizationScene, returnTo?: string) {
  const query = new URLSearchParams({ scene })
  if (returnTo && returnTo !== '/') query.set('returnTo', returnTo)
  return `${authStartPath}?${query}`
}
