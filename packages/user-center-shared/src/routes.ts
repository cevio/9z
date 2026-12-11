import { gatewayHomPath, gatewayViewPath } from '@9z/gateway-shared/paths'

export const userCenter = 'user-center'
export const userCenterUsersListPath = 'users/list'
export type UserCenterPage = 'login' | 'register' | 'profile' | 'forgot-password'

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
