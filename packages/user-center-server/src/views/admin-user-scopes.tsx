'use client'

import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Button } from '@9z/ui-shared/button'
import { CheckboxGroups } from '@9z/ui-shared/checkbox-groups'
import { DialogFooter } from '@9z/ui-shared/dialog'
import { Separator } from '@9z/ui-shared/separator'
import { Spinner } from '@9z/ui-shared/spinner'
import { userScopesApiPath } from '@9z/user-center-shared'
import Check from 'lucide-react/icons/check'
import RefreshCw from 'lucide-react/icons/refresh-cw'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ScopeBinding, ScopeInspection } from '../models/user-scopes.model.js'

export default function AdminUserScopes({ userId }: { userId: string }) {
  const [binding, setBinding] = useState<ScopeInspection>()
  const [selected, setSelected] = useState<string[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const active = useRef<AbortController | null>(null)
  const alert = useRef<HTMLDivElement>(null)

  const request = useCallback(
    async (save?: { binding: ScopeInspection; selected: string[] }) => {
      if (active.current) return
      const controller = new AbortController()
      active.current = controller
      setPending(true)
      setError('')
      setSaved(false)
      let committed = false
      try {
        if (save) {
          const { binding, selected } = save
          const change = {
            userId,
            version: binding.version,
            add: selected.filter(id => !binding.scopes.includes(id)),
            remove: binding.scopes.filter(id => !selected.includes(id)),
          }
          const response = await fetch(userScopesApiPath, {
            signal: controller.signal,
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(change),
          })
          const updated = (await response.json()) as ScopeBinding & { error?: string }
          if (controller.signal.aborted) return
          if (!response.ok) throw new Error(updated.error || '权限保存失败，请重新读取。')
          committed = true
          setBinding({ ...updated, catalogs: binding.catalogs })
          setSelected(updated.scopes)
          setSaved(true)
        }
        const response = await fetch(`${userScopesApiPath}?userId=${userId}`, { signal: controller.signal })
        const data = (await response.json()) as ScopeInspection & { error?: string }
        if (controller.signal.aborted) return
        if (!response.ok) throw new Error(data.error || '权限暂时不可用，请重新读取。')
        setBinding(data)
        setSelected(data.scopes)
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(
            committed
              ? '权限已保存，目录刷新失败，请重新读取。'
              : reason instanceof Error
                ? reason.message
                : '请重新读取权限。',
          )
          requestAnimationFrame(() => alert.current?.focus())
        }
      } finally {
        if (active.current === controller) {
          active.current = null
          setPending(false)
        }
      }
    },
    [userId],
  )

  useEffect(() => {
    void request()
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [request])

  const groups =
    binding?.catalogs.map(group => ({
      id: group.namespace,
      label: group.title,
      items: group.permissions.map(item => ({ id: item.scope, label: item.title, description: item.description })),
    })) ?? []
  const available = new Set(groups.flatMap(group => group.items.map(item => item.id)))
  const inactive = binding?.scopes.filter(scope => !available.has(scope)) ?? []
  if (inactive.length)
    groups.push({
      id: '',
      label: '暂不可用或已撤回',
      items: inactive.map(id => ({ id, label: id, description: '取消勾选将移除已有绑定' })),
    })

  const dirty =
    binding && (selected.length !== binding.scopes.length || selected.some(id => !binding.scopes.includes(id)))
  return (
    <section aria-label="权限设置" className="flex min-w-0 flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 text-base font-semibold tracking-tight">权限设置</h3>
        <Button variant="ghost" size="sm" className="max-sm:min-h-11" disabled={pending} onClick={() => void request()}>
          <RefreshCw data-icon="inline-start" aria-hidden="true" />
          重新读取
        </Button>
      </div>
      {binding &&
        (groups.length ? (
          <div
            className={`min-w-0 [&_[data-slot=field-description]]:text-xs [&_[data-slot=field-description]]:leading-5 [&_[data-slot=field-label]]:bg-transparent! [&_[data-slot=field-label]]:cursor-pointer [&_[data-slot=field]]:gap-0.5 max-sm:[&_[data-slot=field-label]]:min-h-7 ${groups.length === 1 ? '[&>[data-slot=field-group]>[data-slot=field-label]]:hidden [&_[data-slot=collapsible]]:border-t-0 [&_[data-slot=collapsible]]:pt-0' : ''}`}
          >
            <CheckboxGroups
              groups={groups}
              value={selected}
              onChange={value => {
                setSelected(value)
                setSaved(false)
              }}
              disabled={pending}
            />
          </div>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">暂无可分配的权限。</p>
        ))}
      {error && (
        <Alert ref={alert} tabIndex={-1} variant="destructive">
          <AlertDescription className="wrap-anywhere">{error}</AlertDescription>
        </Alert>
      )}
      <Separator />
      <DialogFooter className="flex-row items-center gap-3">
        <span role="status" className="mr-auto inline-flex items-center gap-1 text-xs text-muted-foreground">
          {saved ? (
            <>
              <Check className="size-3.5" aria-hidden="true" />
              已保存
            </>
          ) : pending ? (
            <Spinner aria-label="正在核对权限" />
          ) : dirty ? (
            '尚未保存'
          ) : null}
        </span>
        <Button
          size="sm"
          className="max-sm:min-h-11"
          disabled={pending || !binding || !groups.length}
          onClick={() => binding && void request({ binding, selected })}
        >
          保存权限
        </Button>
      </DialogFooter>
    </section>
  )
}
