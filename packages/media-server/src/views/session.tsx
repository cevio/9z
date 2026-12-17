'use client'
import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import type { MediaAccess } from '../protocol/views.js'
import { apiPath } from '../protocol/routes.js'
import { request as post, RequestError } from './request.js'
import { MediaErrorAlert } from './controls.js'

type Destination = 'reload' | 'unavailable' | { redirectTo: string }
function createSession(access: MediaAccess | undefined, redirect: (path: Destination) => void) {
  const lifetime = new AbortController()
  const { signal } = lifetime
  let checking: AbortController | undefined
  let foreground: Promise<void> | undefined

  function leave(path: Destination = 'reload') {
    lifetime.abort()
    redirect(path)
  }
  async function checkIdentity(background: boolean) {
    if (!access || signal.aborted || (background && checking)) return
    checking?.abort()
    const c = new AbortController()
    checking = c
    try {
      // Bound how long the previous view can remain on screen when the connection stalls.
      const active = AbortSignal.any([signal, c.signal, AbortSignal.timeout(5000)])
      const current = await post<MediaAccess>('access', {}, active)
      if (signal.aborted || c.signal.aborted) return
      if (current.userId !== access.userId || current.level !== access.level) leave()
    } catch (e) {
      if (signal.aborted || c.signal.aborted) return
      if (unauthorized(e)) leave()
      else if (!background) leave('unavailable')
    } finally {
      if (checking === c) checking = undefined
    }
  }
  function verify(fresh = false) {
    if (foreground && !fresh) return foreground
    const pending = checkIdentity(false)
    foreground = pending
    return pending.finally(() => {
      if (foreground === pending) foreground = undefined
    })
  }
  async function run<T>(operation: (signal: AbortSignal) => Promise<T>, cancel?: AbortSignal) {
    const active = cancel ? AbortSignal.any([signal, cancel]) : signal
    // Do not send an action from the old view using a newly signed-in account.
    while (foreground && !active.aborted) await foreground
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
    let away = true
    const markAway = () => {
      away = true
    }
    const check = () => {
      if (document.hidden) return markAway()
      // A single return can trigger both visibilitychange and focus. A later return needs a fresh check.
      void verify(away)
      away = false
    }
    const asset = (event: Event) => {
      const target = event.target
      if (
        (target instanceof HTMLImageElement || target instanceof HTMLVideoElement) &&
        target.getAttribute('src')?.startsWith(apiPath('items/'))
      )
        void checkIdentity(true)
    }
    if (access) {
      check()
      window.addEventListener('blur', markAway, { signal })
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
