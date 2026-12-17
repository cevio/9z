'use client'

import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@9z/ui-shared/alert-dialog'
import { DropdownMenuItem } from '@9z/ui-shared/dropdown-menu'
import { SiteAccountLink, SiteMemberMenu } from '@9z/ui-shared/site-header'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import LogOut from 'lucide-react/icons/log-out'
import { useRef, useState } from 'react'
import type { HomeAccount } from './index.js'

type MenuOptions = { compact?: boolean; disabled?: boolean }
export function AccountMenu({ account, ...options }: { account: HomeAccount } & MenuOptions) {
  if (account.kind === 'unavailable') {
    return (
      <span role="status" className="px-2 text-center text-xs text-muted-foreground sm:pl-0 sm:pr-4">
        登录状态不可用
      </span>
    )
  }
  if (account.kind === 'guest') {
    return (
      <SiteAccountLink href={account.loginHref}>
        登录
        <ArrowUpRight aria-hidden="true" strokeWidth={1.8} className="size-3.5 text-foreground/70" />
      </SiteAccountLink>
    )
  }
  return <MemberMenu account={account} {...options} />
}

function MemberMenu({ account, ...options }: { account: Extract<HomeAccount, { kind: 'member' }> } & MenuOptions) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [confirm, setConfirm] = useState(false)
  const [status, setStatus] = useState<'idle' | 'pending' | 'failed'>('idle')
  const pending = status === 'pending'

  async function logout() {
    setStatus('pending')
    try {
      const response = await fetch(account.logoutHref, { method: 'DELETE' })
      if (!response.ok) return setStatus('failed')
      const { redirectTo } = await response.json()
      window.location.replace(redirectTo)
    } catch {
      setStatus('failed')
    }
  }

  return (
    <>
      <SiteMemberMenu
        {...options}
        label="账户菜单"
        name={account.name}
        email={account.email}
        avatarUrl={account.avatarUrl}
        profileHref={account.profileHref}
        triggerRef={trigger}
        onCloseAutoFocus={event => {
          if (confirm) event.preventDefault()
        }}
      >
        <DropdownMenuItem
          aria-haspopup="dialog"
          onSelect={() => {
            setStatus('idle')
            setConfirm(true)
          }}
        >
          <LogOut aria-hidden="true" />
          退出登录
        </DropdownMenuItem>
      </SiteMemberMenu>
      <AlertDialog open={confirm} onOpenChange={open => !pending && setConfirm(open)}>
        <AlertDialogContent
          data-ui-theme="site"
          size="sm"
          className="font-home"
          aria-busy={pending}
          onCloseAutoFocus={event => {
            event.preventDefault()
            trigger.current?.focus()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>退出登录？</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">你将退出当前账号 {account.name}。</AlertDialogDescription>
          </AlertDialogHeader>
          {status === 'failed' && (
            <Alert variant="destructive">
              <AlertDescription>退出登录失败，请重试。</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={pending}
              onClick={event => {
                event.preventDefault()
                void logout()
              }}
            >
              {pending ? '正在退出…' : '确认退出'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
