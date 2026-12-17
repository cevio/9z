import { apiPath } from '../protocol/routes.js'
export class RequestError extends Error {
  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(detail)
  }
}
export async function request<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(apiPath(`manage/${path}`), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const result = await response.json()
  if (!response.ok) throw new RequestError(response.status, result.error ?? '操作失败，请重新查询。')
  return result.data
}
export function message(error: unknown) {
  return error instanceof RequestError ? error.message : '未能确认结果，请刷新后核对。'
}
