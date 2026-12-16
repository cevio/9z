import { passkeyApiPath, type PasskeyAction } from '@9z/user-center-shared'
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
  type PublicKeyCredentialRequestOptionsJSON,
  type PublicKeyCredentialCreationOptionsJSON,
} from '@simplewebauthn/browser'
import { useCallback, useEffect, useRef, useState } from 'react'
import { requestError } from './account-request.js'

export class PasskeyError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message)
  }
}

// Render the same choice in SSR and during hydration. Only the browser can check device support.
export function usePasskeySupport() {
  const [supported, setSupported] = useState(true)
  useEffect(() => setSupported(browserSupportsWebAuthn()), [])
  return supported
}

export function usePasskeyTask(enabled = true) {
  const active = useRef<AbortController | null>(null)
  const [pending, setPending] = useState(false)
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )
  useEffect(() => {
    if (!enabled) active.current?.abort()
  }, [enabled])
  const run = useCallback(async (task: (signal: AbortSignal) => Promise<void>, fail: (error: PasskeyError) => void) => {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    try {
      await task(controller.signal)
    } catch (error) {
      if (!controller.signal.aborted) fail(error instanceof PasskeyError ? error : new PasskeyError(requestError))
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(false)
      }
    }
  }, [])
  return { pending, run }
}

export async function passkeyRequest<Result = void>(
  action: PasskeyAction,
  body: object,
  signal: AbortSignal,
): Promise<Result> {
  const response = await fetch(passkeyApiPath(action), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const data = await response.json()
  signal.throwIfAborted()
  if (!response.ok || data?.ok !== true)
    throw new PasskeyError(data?.error || requestError, response.status, data?.code)
  return data
}

async function promptDevice<T>(signal: AbortSignal, start: () => Promise<T>) {
  signal.throwIfAborted()
  const cancel = () => WebAuthnAbortService.cancelCeremony()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    return await start()
  } catch (error) {
    if (error instanceof Error) {
      if (
        error.name === 'InvalidStateError' ||
        ('code' in error && error.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED')
      ) {
        throw new PasskeyError('这把通行密钥已添加，请选择其他保存位置。')
      }
      if (error.name === 'NotAllowedError' || error.name === 'AbortError') {
        throw new PasskeyError('未完成通行密钥验证，请重试或使用密码。')
      }
    }
    throw new PasskeyError('无法使用通行密钥，请检查设备或更换验证方式。')
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export async function prepareRegistration(expectedUserId: string, signal: AbortSignal) {
  const { options } = await passkeyRequest<{ options: PublicKeyCredentialCreationOptionsJSON }>(
    'register',
    { expectedUserId },
    signal,
  )
  const response = await promptDevice(signal, () => startRegistration({ optionsJSON: options }))
  return { challenge: options.challenge, response }
}

export async function authenticatePasskey(
  input: { loginChallenge: string } | { expectedUserId: string },
  signal: AbortSignal,
) {
  const action = 'loginChallenge' in input ? 'login' : 'verify'
  const { options } = await passkeyRequest<{ options: PublicKeyCredentialRequestOptionsJSON }>(action, input, signal)
  const response = await promptDevice(signal, () => startAuthentication({ optionsJSON: options }))
  return passkeyRequest<{ redirectTo?: string }>(action, { ...input, challenge: options.challenge, response }, signal)
}
