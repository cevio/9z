export const loginExpired = { status: 409, code: 'login_expired' } as const

export function isLoginExpired(status: number, code?: string) {
  return status === loginExpired.status && code === loginExpired.code
}
