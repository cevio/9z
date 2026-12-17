'use client'
import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import type { MediaAccess } from '../protocol/views.js'
import { apiPath } from '../protocol/routes.js'
import { request as post, RequestError } from './request.js'
import { MediaErrorAlert } from './controls.js'

type Destination = 'reload' | 'unavailable' | { redirectTo: string }
// Portalled dialogs can set visibility explicitly. Conceal them without resetting scroll positions.
function conceal(hidden: boolean) {
  document.body.classList.toggle('**:transition-none!', hidden)
  document.body.classList.toggle('**:invisible!', hidden)
}
function createSession(access: MediaAccess | undefined, redirect: (path: Destination) => void) {
  const lifetime = new AbortController()
  const { signal } = lifetime
  let checking: AbortController | undefined

  function leave(path: Destination = 'reload') {
    lifetime.abort()
    redirect(path)
  }
  async function verify(background = false) {
    if (!access || signal.aborted || (background && checking)) return
    checking?.abort()
    const c = new AbortController()
    checking = c
    if (!background) conceal(true)
    try {
      const current = await post<MediaAccess>('access', {}, AbortSignal.any([signal, c.signal]))
      if (signal.aborted || c.signal.aborted) return
      if (current.userId !== access.userId || current.level !== access.level) leave()
      else if (!document.hidden) conceal(false)
    } catch (e) {
      if (signal.aborted || c.signal.aborted) return
      if (unauthorized(e)) leave()
      else if (!background) leave('unavailable')
    } finally {
      if (checking === c) checking = undefined
    }
  }
  async function run<T>(operation: (signal: AbortSignal) => Promise<T>, cancel?: AbortSignal) {
    const active = cancel ? AbortSignal.any([signal, cancel]) : signal
    active.throwIfAborted()
    try {
      const result = await operation(active)
      active.throwIfAborted()
      return result
    } catch (e) {
      if (!active.aborted && unauthorized(e)) leave()
      throw e
    }
  }
  function request<T>(path: string, body: unknown, cancel?: AbortSignal) {
    return run(active => post<T>(path, body, active), cancel)
  }
  function listen() {
    const check = () => {
      if (document.hidden) conceal(true)
      else void verify()
    }
    const asset = (event: Event) => {
      const target = event.target
      if (
        (target instanceof HTMLImageElement || target instanceof HTMLVideoElement) &&
        target.getAttribute('src')?.startsWith(apiPath('items/'))
      )
        void verify(true)
    }
    if (access) {
      check()
      window.addEventListener('focus', check, { signal })
      document.addEventListener('visibilitychange', check, { signal })
      document.addEventListener('error', asset, { capture: true, signal })
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) leave()
    }
    window.addEventListener('pageshow', restore)
    window.addEventListener('pagehide', () => lifetime.abort(), { signal })
    return () => {
      lifetime.abort()
      window.removeEventListener('pageshow', restore)
      conceal(false)
    }
  }
  return { request, run, verify, leave, listen }
}

function unauthorized(e: unknown) {
  return e instanceof RequestError && (e.status === 401 || e.status === 403)
}
const Session = createContext<ReturnType<typeof createSession> | null>(null)
export function useMediaSession() {
  const client = useContext(Session)
  if (!client) throw new Error('Missing media session')
  return client
}

export function MediaSession({ access, children }: { access?: MediaAccess; children: ReactNode }) {
  const [destination, redirect] = useState<Destination>()
  const [session] = useState(() => createSession(access, redirect))
  useLayoutEffect(() => {
    if (!destination) return session.listen()
  }, [session, destination])
  useEffect(() => {
    if (destination === 'reload') location.reload()
    if (typeof destination === 'object') location.replace(destination.redirectTo)
  }, [destination])
  if (destination === 'unavailable')
    return (
      <div className="mx-auto max-w-lg px-4 py-12">
        <MediaErrorAlert error="暂时无法验证身份" retry={() => location.reload()} />
      </div>
    )
  return destination === undefined ? <Session value={session}>{children}</Session> : null
}
