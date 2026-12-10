import { loginExpired } from '@9z/auth-center-shared/failure'

export class AuthorizationError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message)
    this.name = 'AuthorizationError'
  }
}

export function expiredLogin() {
  return new AuthorizationError(loginExpired.status, '登录请求已失效，请重新发起。', loginExpired.code)
}
