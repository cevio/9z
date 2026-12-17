const messages = {
  NOT_FOUND: '内容不存在，或不属于所选大组。',
  CONFLICT: '地址已被使用，或仍有下级内容（含停用内容）。请核对后再操作。',
  LIMIT_REACHED: '每个大组最多 64 个分类，停用分类也计入上限。',
  FORBIDDEN: '没有执行此操作的权限。',
  INVALID: '请检查提交的字段。',
  UNAVAILABLE: '服务暂时不可用，请重新查询后再试。',
  UNAUTHORIZED: '请重新登录。',
}
export class ResourcesError extends Error {
  constructor(
    readonly code: keyof typeof messages,
    message = messages[code],
  ) {
    super(message)
  }
}
export function required<T>(value: T | null | undefined): T {
  if (value == null) throw new ResourcesError('NOT_FOUND')
  return value
}
export function permit(allowed: boolean): asserts allowed {
  if (!allowed) throw new ResourcesError('FORBIDDEN')
}
