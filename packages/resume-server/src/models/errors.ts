import type { ResumeErrorKind } from '../protocol/contracts.js'

export class ResumeError extends Error {
  constructor(
    public readonly kind: ResumeErrorKind,
    message: string,
  ) {
    super(message)
  }
}

export function workspaceChanged(): never {
  throw new ResumeError('precondition', '登录账号或简历已更换，请重新打开页面')
}
