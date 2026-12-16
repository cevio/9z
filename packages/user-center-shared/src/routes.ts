import { gatewayHomPath, gatewayViewPath } from '@9z/gateway-shared/paths'

export const userCenter = 'user-center'
export const userScopesPath = 'users/scopes'
export const userScopesApiPath = gatewayHomPath(userCenter, userScopesPath)
export const userCenterUsersListPath = 'users/list'
export const userCenterUserForbiddenPath = 'users/forbidden'
export const userCenterUserForbiddenApiPath = gatewayHomPath(userCenter, userCenterUserForbiddenPath)
export const userCenterLoginForbiddenPath = gatewayViewPath(userCenter, 'login-forbidden')
export const userAccountForbiddenCode = 'ACCOUNT_FORBIDDEN'
export type UserCenterPage = 'login' | 'register' | 'profile' | 'forgot-password'

export type PasskeyAction = 'register' | 'rename' | 'remove' | 'login' | 'verify'

export function passkeyPath(action: PasskeyAction) {
  return `passkeys/${action}`
}

export function passkeyApiPath(action: PasskeyAction) {
  return gatewayHomPath(userCenter, passkeyPath(action))
}

export function userCenterPagePath(page: UserCenterPage) {
  return gatewayViewPath(userCenter, page)
}

export function userCenterApiPath(page?: UserCenterPage) {
  return gatewayHomPath(userCenter, page)
}

const loginPath = userCenterPagePath('login')

export const userCenterLoginEntry = {
  path: loginPath,
  submitPath: userCenterApiPath(),
  location(challenge: string, returnTo: string) {
    const query = new URLSearchParams({ loginChallenge: challenge })
    if (returnTo !== '/') query.set('returnTo', returnTo)
    return `${loginPath}?${query}`
  },
}
