'use client'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@9z/ui-shared/alert-dialog'
import { Button } from '@9z/ui-shared/button'
import { Spinner } from '@9z/ui-shared/spinner'
import { userLevelApiPath, userLevels, userCenterUserForbiddenApiPath } from '@9z/user-center-shared'
import Ban from 'lucide-react/icons/ban'
import CircleCheck from 'lucide-react/icons/circle-check'
import { useRef, useState } from 'react'

interface UpdateStatusResponse {
  ok?: boolean
  forbidden?: boolean
  error?: string
}

const requestError = '操作失败，请重试。'

export function useAdminUserStatus(userId: string, initialForbidden: boolean) {
  const [forbidden, setForbidden] = useState(initialForbidden)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const inFlight = useRef(false)

  async function updateStatus(nextForbidden: boolean) {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError(undefined)
    setForbidden(nextForbidden)
    let confirmed = forbidden
    try {
      const response = await fetch(userCenterUserForbiddenApiPath, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId, forbidden: nextForbidden }),
      })
      const body = (await response.json()) as UpdateStatusResponse
      if (response.ok && body?.ok === true && typeof body.forbidden === 'boolean') {
        confirmed = body.forbidden
      } else {
        setError(typeof body?.error === 'string' && body.error ? body.error : requestError)
      }
    } catch {
      setError(requestError)
    } finally {
      setForbidden(confirmed)
      setPending(false)
      inFlight.current = false
    }
  }

  return { forbidden, pending, error, updateStatus }
}

export function StatusLabel({ forbidden }: { forbidden: boolean }) {
  return (
    <span
      className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap ${forbidden ? 'text-destructive' : ''}`}
      aria-live="polite"
    >
      {forbidden ? (
        <Ban className="size-3.5" aria-hidden="true" />
      ) : (
        <CircleCheck className="size-3.5 text-muted-foreground" aria-hidden="true" />
      )}
      {forbidden ? '已禁用' : '正常'}
    </span>
  )
}

interface StatusActionProps {
  email: string
  status: ReturnType<typeof useAdminUserStatus>
}

export function StatusAction({ email, status }: StatusActionProps) {
  const { forbidden, pending, updateStatus } = status
  const action = forbidden ? '恢复' : '禁用'
  const Icon = forbidden ? CircleCheck : Ban
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant="outline" className="max-sm:min-h-11" disabled={pending} aria-busy={pending}>
          {pending ? <Spinner data-icon="inline-start" /> : <Icon data-icon="inline-start" aria-hidden="true" />}
          {action}账号
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent data-ui-theme="control" className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{action}账号？</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">
            {email} {forbidden ? '恢复后可以重新登录，原有会话仍然失效。' : '将退出所有已登录设备，恢复前无法登录。'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel size="sm" className="max-sm:min-h-11">
            取消
          </AlertDialogCancel>
          <AlertDialogAction
            size="sm"
            className="max-sm:min-h-11"
            variant={forbidden ? 'default' : 'destructive'}
            onClick={() => void updateStatus(!forbidden)}
          >
            确认{action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function LevelAction({
  userId,
  email,
  level,
  onSaved,
}: {
  userId: string
  email: string
  level: 0 | 1
  onSaved: (level: 0 | 1) => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const promote = level === userLevels.member
  const next = promote ? userLevels.admin : userLevels.member
  const action = promote ? '设为管理员' : '设为普通成员'
  async function save() {
    if (pending) return
    setPending(true)
    setError('')
    try {
      const response = await fetch(userLevelApiPath, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId, level: next }),
      })
      const body = await response.json()
      if (response.ok && body.ok && body.level === next) onSaved(next)
      else setError(body.error || requestError)
    } catch {
      setError('无法确认结果，请刷新后核对。')
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">后台访问</span>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button size="sm" variant="outline" disabled={pending}>
              {pending && <Spinner />}
              {action}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent data-ui-theme="control">
            <AlertDialogHeader>
              <AlertDialogTitle>{action}？</AlertDialogTitle>
              <AlertDialogDescription className="wrap-anywhere">
                {email}{' '}
                {promote
                  ? '将可以进入后台。各服务已有的授权会恢复生效，请先核对。'
                  : '将立即失去后台访问权。各服务已有的授权会保留，再次提升后恢复。'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction disabled={pending} onClick={() => void save()}>
                确认{action}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
