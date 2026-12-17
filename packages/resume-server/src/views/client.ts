import { apiPath } from '../protocol/routes.js'
import { z } from 'zod'
export class RequestError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export async function request<T>(operation: string, input: unknown, signal: AbortSignal, ifMatch?: string): Promise<T> {
  const response = await fetch(apiPath(operation), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(ifMatch && { 'if-match': ifMatch }) },
    body: JSON.stringify(input),
    signal,
    cache: 'no-store',
  })
  const result = await response.json()
  signal.throwIfAborted()
  if (response.status === 401) window.location.reload()
  if (!response.ok || result.code !== 0) throw new RequestError(response.status, result.error || '操作失败，请重试')
  return result.data
}
export function errorText(error: unknown) {
  if (error instanceof RequestError) return error.message
  if (error instanceof z.ZodError) {
    const problem = error.issues[0]
    const key = problem.path.join('.')
    if (key === 'basics.email') return '请检查联系邮箱格式'
    if (key === 'basics.homepage' || key === 'basics.avatarUrl' || key.endsWith('.url'))
      return '请使用 http 或 https 地址'
    return /[\u4e00-\u9fa5]/u.test(problem.message) ? problem.message : '请检查输入内容和日期格式'
  }
  return '网络异常，操作结果未确认，请重新读取。'
}
