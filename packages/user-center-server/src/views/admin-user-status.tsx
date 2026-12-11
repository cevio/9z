'use client'

import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Switch } from '@9z/ui-shared/switch'
import { TableCell } from '@9z/ui-shared/table'
import { userCenterUserForbiddenApiPath } from '@9z/user-center-shared'
import { useRef, useState } from 'react'

interface AdminUserStatusProps {
  userId: string
  initialForbidden: boolean
  isCurrentUser: boolean
  emailLabelId: string
}

interface UpdateStatusResponse {
  ok?: boolean
  forbidden?: boolean
  error?: string
}

const requestError = '操作失败，请重试。'

export default function AdminUserStatus({
  userId,
  initialForbidden,
  isCurrentUser,
  emailLabelId,
}: AdminUserStatusProps) {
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

  return (
    <>
      <TableCell className="px-4 py-3" aria-live="polite">
        {forbidden ? '已禁用' : '正常'}
      </TableCell>
      <TableCell className="px-4 py-3">
        {isCurrentUser ? (
          <span className="text-muted-foreground">当前账号</span>
        ) : (
          <Switch
            className="[--ring:var(--primary)]"
            checked={forbidden}
            readOnly={pending}
            aria-label="禁用账号"
            aria-busy={pending}
            aria-describedby={emailLabelId}
            onCheckedChange={updateStatus}
          />
        )}
        {error && (
          <Alert variant="destructive" className="mt-2 max-w-56 whitespace-normal">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </TableCell>
    </>
  )
}
