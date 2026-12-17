import { apiPath } from '../protocol/routes.js'
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function request<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(apiPath(path), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
  })
  if (!res.ok) {
    const info = await res.json().catch(() => null)
    throw new RequestError(res.status, info?.error ?? '操作失败，请重试')
  }
  return (await res.json()).data
}
export const message = (cause: unknown) => (cause instanceof RequestError ? cause.message : '网络中断，请稍后重试')
