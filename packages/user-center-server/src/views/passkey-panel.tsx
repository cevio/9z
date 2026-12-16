'use client'

import { useState } from 'react'
import { type PasskeySummary, passkeyVerificationRequired } from '../protocol/passkeys.js'
import {
  type PasskeyError,
  usePasskeyTask,
  passkeyRequest,
  authenticatePasskey,
  prepareRegistration,
  usePasskeySupport,
} from './passkey-request.js'
import { PasskeyItem } from './passkey-item.js'
import { InputField } from './account-field.js'
import { Button } from '@9z/ui-shared/button'
import { FieldError, FieldDescription, FieldSeparator } from '@9z/ui-shared/field'
import { ItemGroup } from '@9z/ui-shared/item'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@9z/ui-shared/empty'
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogDescription, DialogFooter } from '@9z/ui-shared/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from '@9z/ui-shared/alert-dialog'
import { Spinner } from '@9z/ui-shared/spinner'
import Check from 'lucide-react/icons/check'
import FingerprintPattern from 'lucide-react/icons/fingerprint-pattern'
import Plus from 'lucide-react/icons/plus'

type Action = 'add' | PasskeySummary
type DialogState =
  | { kind: 'remove'; target: PasskeySummary }
  | { kind: 'verify'; target: Action; registration?: Awaited<ReturnType<typeof prepareRegistration>> }

type PasskeyPanelProps = { expectedUserId: string; initialKeys: PasskeySummary[]; active: boolean }

export function PasskeyPanel({ expectedUserId, initialKeys, active }: PasskeyPanelProps) {
  const { run, pending } = usePasskeyTask(active)
  const [items, setItems] = useState(initialKeys)
  const [edit, setEdit] = useState<string | null>(null)
  const [dialog, setDialog] = useState<DialogState>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const supported = usePasskeySupport()

  function fail(cause: PasskeyError) {
    setError(cause.message)
  }
  function clear() {
    setError('')
    setNotice('')
  }
  function rename(id: string, name: string, close: () => void) {
    clear()
    void run(async signal => {
      await passkeyRequest('rename', { expectedUserId, id, name }, signal)
      setItems(current => current.map(item => (item.id === id ? { ...item, name } : item)))
      close()
      setNotice('密钥名称已更新。')
    }, fail)
  }
  function change(target: Action, verify?: { password: string } | { passkey: true }) {
    clear()
    let registration = dialog?.kind === 'verify' ? dialog.registration : undefined
    void run(
      async signal => {
        if (verify) {
          if ('password' in verify)
            await passkeyRequest('verify', { expectedUserId, password: verify.password }, signal)
          else await authenticatePasskey({ expectedUserId }, signal)
          setDialog(undefined)
        }
        if (target === 'add') {
          registration ??= await prepareRegistration(expectedUserId, signal)
          const { key } = await passkeyRequest<{ key: PasskeySummary }>(
            'register',
            { expectedUserId, ...registration },
            signal,
          )
          setItems(current => [key, ...current])
          setNotice('通行密钥已添加。')
        } else {
          await passkeyRequest('remove', { expectedUserId, id: target.id }, signal)
          setItems(current => current.filter(item => item.id !== target.id))
          setNotice('通行密钥已移除。')
          setDialog(undefined)
        }
      },
      cause => {
        if (cause.code === passkeyVerificationRequired) setDialog({ kind: 'verify', target, registration })
        else fail(cause)
      },
    )
  }
  function close(open: boolean) {
    if (open || pending) return
    setDialog(undefined)
    clear()
  }
  function refocus(event: Event) {
    event.preventDefault()
    const id = dialog && dialog.target !== 'add' ? `manage-${dialog.target.id}` : 'add-key'
    requestAnimationFrame(() => {
      if (!document.querySelector('[role=dialog],[role=alertdialog]')) {
        const trigger = document.getElementById(id) ?? document.getElementById('add-key')
        trigger?.focus({ preventScroll: true })
      }
    })
  }
  const removing = dialog?.kind === 'remove' ? dialog.target : null
  const verifying = dialog?.kind === 'verify' ? dialog.target : null
  const add = (
    <Button
      id="add-key"
      size="sm"
      className="max-sm:min-h-10"
      onClick={() => change('add')}
      disabled={!supported || pending || !!edit}
    >
      {pending && !dialog && !edit ? (
        <Spinner data-icon="inline-start" aria-hidden="true" />
      ) : (
        <Plus data-icon="inline-start" aria-hidden="true" />
      )}
      添加密钥
    </Button>
  )
  return (
    <section aria-labelledby="keys-heading" className="flex min-w-0 flex-col gap-4">
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-2">
        <h2 id="keys-heading" className="m-0 text-xl leading-8 font-semibold tracking-tight">
          通行密钥
        </h2>
        <p className="col-span-full row-start-2 m-0 text-sm leading-6 text-balance text-muted-foreground">
          用指纹、面容或设备 PIN 码登录，无需输入密码。
        </p>
        {!!items.length && <div className="col-start-2 row-start-1">{add}</div>}
      </div>
      {!supported && (
        <FieldDescription role="status">此浏览器不支持添加通行密钥。请换用支持的浏览器。</FieldDescription>
      )}
      {items.length ? (
        <ItemGroup className="m-0 p-0" aria-label="已添加的通行密钥">
          {items.map((item, index) => (
            <PasskeyItem
              key={item.id}
              item={item}
              index={index}
              edit={edit === item.id}
              pending={pending}
              setEdit={id => {
                clear()
                setEdit(id)
              }}
              rename={(name, close) => rename(item.id, name, close)}
              remove={() => {
                clear()
                setDialog({ kind: 'remove', target: item })
              }}
            />
          ))}
        </ItemGroup>
      ) : (
        <Empty className="gap-4 border border-dashed px-4 py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FingerprintPattern aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>尚未添加通行密钥</EmptyTitle>
            <EmptyDescription>可以将通行密钥保存在手机、电脑或安全密钥上。</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{add}</EmptyContent>
        </Empty>
      )}
      {!dialog && error && <FieldError>{error}</FieldError>}
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
            <Check className="size-4 shrink-0" aria-hidden="true" />
            {notice}
          </div>
        )}
      </div>
      <AlertDialog open={!!removing} onOpenChange={close}>
        <AlertDialogContent
          data-ui-theme="site"
          onCloseAutoFocus={refocus}
          className="max-h-[92dvh] overflow-y-auto font-home sm:max-w-[410px]"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>移除通行密钥？</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere leading-6">
              移除后，{removing?.backupEligible ? '所有设备都无法再使用' : '你将无法再使用'}「{removing?.name}
              」登录本站。
              {items.length === 1 ? '这是最后一把通行密钥，你仍可使用邮箱和密码登录。' : '其他通行密钥仍可使用。'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removing && error && <FieldError>{error}</FieldError>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={pending}
              variant="destructive"
              onClick={e => {
                e.preventDefault()
                if (removing) change(removing)
              }}
            >
              确认移除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={!!verifying} onOpenChange={close}>
        <DialogContent
          data-ui-theme="site"
          className="max-h-[92dvh] gap-5 overflow-y-auto font-home sm:max-w-[400px]"
          showCloseButton={false}
          onCloseAutoFocus={refocus}
        >
          <DialogHeader className="items-start gap-2 text-left">
            <DialogTitle>请先确认是你本人</DialogTitle>
            <DialogDescription className="wrap-anywhere text-left leading-6">
              验证后将继续{verifying === 'add' ? '添加通行密钥' : `移除「${verifying?.name}」`}。
            </DialogDescription>
          </DialogHeader>
          {!!items.length && supported && (
            <>
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => {
                  if (verifying) change(verifying, { passkey: true })
                }}
              >
                <FingerprintPattern data-icon="inline-start" aria-hidden="true" />
                使用通行密钥验证
              </Button>
              <FieldSeparator>或使用当前密码</FieldSeparator>
            </>
          )}
          <form
            className="flex flex-col gap-5"
            method="post"
            onSubmit={event => {
              event.preventDefault()
              const password = new FormData(event.currentTarget).get('password')
              if (verifying && typeof password === 'string') change(verifying, { password })
            }}
          >
            <InputField
              id="passkey-password"
              label="当前密码"
              type="password"
              name="password"
              autoComplete="current-password"
              required
              readOnly={pending}
              reveal
            />
            {verifying && error && <FieldError>{error}</FieldError>}
            <DialogFooter>
              <Button variant="outline" disabled={pending} onClick={() => close(false)}>
                取消
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Spinner aria-hidden="true" />}验证并继续
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}
