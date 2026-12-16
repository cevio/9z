import type { AuthorizationScene } from '@9z/auth-center-shared/scene'
import { type UserCenterPage, userCenterApiPath } from '@9z/user-center-shared'
import { useCallback, useEffect, useRef, useState } from 'react'
import { verificationCodeLength, verificationCodeMessage } from '../protocol/account-rules.js'

type AccountPayload = Record<string, string>
export type RequestAction = 'check' | 'send' | 'save'
type AuthorizationResponse = { loginRequired?: boolean; loginChallenge?: string; redirectTo?: string }
type AccountSuccess = AuthorizationResponse & { ok: true }
type AccountError = { message: string; field?: string; status?: number }
type AccountResponse = AuthorizationResponse & {
  ok?: boolean
  error?: string
  field?: string
  code?: string
}
type RequestOptions = {
  isCurrent?: () => boolean
  onError?: (status: number, code?: string) => void
  onRetryAfter?: (seconds: number) => void
}

export const requestError = '暂时无法完成操作，请稍后重试。'

function formInput(form: HTMLFormElement, name: string) {
  const field = form.elements.namedItem(name)
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : null
}

function inputError(input: HTMLInputElement | HTMLTextAreaElement) {
  const value = input.name === 'password' || input.name === 'confirmation' ? input.value : input.value.trim()
  if (input.required && !value) {
    return `请填写${input.labels?.[0]?.textContent?.trim()}。`
  }
  if (input.validity.typeMismatch) {
    return input.type === 'email' ? '请输入有效的邮箱地址。' : '请输入有效的网址。'
  }
  if (input.name === 'code' && (value.length !== verificationCodeLength || input.validity.patternMismatch)) {
    return verificationCodeMessage
  }
  return ''
}

export function useAccountRequest(route: UserCenterPage) {
  const busy = useRef(false)
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState<RequestAction | null>(null)
  const [error, setError] = useState<AccountError | null>(null)

  useEffect(() => {
    setReady(true)
  }, [])

  const reject = useCallback((form: HTMLFormElement, message: string, field?: string, status?: number) => {
    const input = field ? formInput(form, field) : null
    setError({ message, field: input?.name, status })
    input?.focus()
  }, [])

  function check(form: HTMLFormElement, name?: string) {
    for (const input of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) {
      if (name && input.name !== name) continue
      const message = inputError(input)
      if (message) {
        reject(form, message, input.name)
        return false
      }
    }
    return true
  }

  const run = useCallback(
    async (
      form: HTMLFormElement,
      action: RequestAction,
      payload: AccountPayload | { scene: AuthorizationScene.Web; params: { returnTo: string } },
      options: RequestOptions = {},
    ): Promise<AccountSuccess | undefined> => {
      if (busy.current) return
      const isCurrent = () => form.isConnected && options.isCurrent?.() !== false
      busy.current = true
      setPending(action)
      setError(null)
      try {
        const response = await fetch(userCenterApiPath(route), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const body = (await response.json().catch(() => null)) as AccountResponse | null
        if (!isCurrent()) return
        if (options.onRetryAfter) {
          const retryAfter = Number(response.headers.get('retry-after'))
          if (Number.isSafeInteger(retryAfter) && retryAfter > 0) options.onRetryAfter(retryAfter)
        }
        if (response.ok && body?.ok === true) {
          return {
            ok: true,
            loginRequired: body.loginRequired === true,
            loginChallenge: typeof body.loginChallenge === 'string' ? body.loginChallenge : undefined,
            redirectTo: typeof body.redirectTo === 'string' ? body.redirectTo : undefined,
          }
        }
        reject(
          form,
          typeof body?.error === 'string' && body.error ? body.error : requestError,
          typeof body?.field === 'string' ? body.field : undefined,
          response.status,
        )
        options.onError?.(response.status, body?.code)
      } catch {
        if (isCurrent()) reject(form, requestError)
      } finally {
        busy.current = false
        setPending(null)
      }
    },
    [reject, route],
  )

  return {
    ready,
    pending,
    errorStatus: error?.status,
    formError: error && !error.field ? error.message : undefined,
    fieldError: (name: string) => (error?.field === name ? error.message : undefined),
    clearError: () => setError(null),
    reject,
    check,
    run,
  }
}
