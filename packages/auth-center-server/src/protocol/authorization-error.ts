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
  return new AuthorizationError(409, '登录请求已失效，请重新发起。', 'login_expired')
}
