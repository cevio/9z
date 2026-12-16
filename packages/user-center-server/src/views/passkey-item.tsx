'use client'

import { type FormEvent, useState, useRef, useLayoutEffect } from 'react'
import { type PasskeySummary, passkeyNameLimit } from '../protocol/passkeys.js'
import { Button } from '@9z/ui-shared/button'
import { Input } from '@9z/ui-shared/input'
import { Field, FieldError, FieldLabel } from '@9z/ui-shared/field'
import {
  Item,
  ItemContent,
  ItemTitle,
  ItemDescription,
  ItemMedia,
  ItemActions,
  ItemSeparator,
} from '@9z/ui-shared/item'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@9z/ui-shared/dropdown-menu'
import { Badge } from '@9z/ui-shared/badge'
import Check from 'lucide-react/icons/check'
import X from 'lucide-react/icons/x'
import Usb from 'lucide-react/icons/usb'
import Cloud from 'lucide-react/icons/cloud'
import Monitor from 'lucide-react/icons/monitor'
import Ellipsis from 'lucide-react/icons/ellipsis'
import Pencil from 'lucide-react/icons/pencil'
import Trash2 from 'lucide-react/icons/trash-2'

const date = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
})
type PasskeyItemProps = {
  item: PasskeySummary
  index: number
  edit: boolean
  pending: boolean
  setEdit: (id: string | null) => void
  rename: (name: string, close: () => void) => void
  remove: () => void
}
export function PasskeyItem({ item, index, edit, setEdit, rename, remove, pending }: PasskeyItemProps) {
  const { id, name, backupEligible: synced } = item
  const Icon = item.securityKey ? Usb : synced ? Cloud : Monitor
  const added = date.format(new Date(item.createdAt))
  const used = item.lastUsedAt ? `上次使用于${date.format(new Date(item.lastUsedAt))}` : '尚未使用'
  const [value, change] = useState(name)
  const [invalid, setInvalid] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const skipFocus = useRef(false)
  useLayoutEffect(() => {
    if (edit) {
      change(name)
      setInvalid(false)
      input.current?.select()
    }
  }, [edit, name])
  function close() {
    setEdit(null)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!value.trim()) {
      setInvalid(true)
      input.current?.focus()
      return
    }
    rename(value.trim(), close)
  }
  return (
    <li>
      {index > 0 && <ItemSeparator />}
      <Item className="flex-nowrap gap-3.5 px-0 py-4">
        <ItemMedia variant="icon" className="size-10 translate-y-0! self-center! rounded-xl border-0">
          <Icon aria-hidden="true" strokeWidth={1.75} className="size-5" />
        </ItemMedia>
        {edit ? (
          <form
            className="flex min-w-0 flex-1 items-start gap-1"
            noValidate
            onSubmit={save}
            onKeyDown={e => {
              if (!pending && e.key === 'Escape') close()
            }}
          >
            <Field data-invalid={invalid} className="min-w-0 flex-1 gap-1">
              <FieldLabel htmlFor="key-name" className="sr-only">
                密钥名称
              </FieldLabel>
              <Input
                readOnly={pending}
                maxLength={passkeyNameLimit}
                ref={input}
                id="key-name"
                autoComplete="off"
                value={value}
                onChange={e => {
                  change(e.target.value)
                  setInvalid(false)
                }}
                aria-invalid={invalid}
                aria-describedby={invalid ? 'key-error' : undefined}
                required
              />
              <FieldError id="key-error">{invalid ? '请输入密钥名称。' : ''}</FieldError>
            </Field>
            <Button disabled={pending} type="submit" variant="ghost" size="icon" aria-label="保存名称">
              <Check aria-hidden="true" />
            </Button>
            <Button disabled={pending} size="icon" variant="ghost" aria-label="取消编辑" onClick={close}>
              <X aria-hidden="true" />
            </Button>
          </form>
        ) : (
          <>
            <ItemContent className="min-w-0 gap-1.5">
              <ItemTitle className="max-w-full flex-wrap gap-x-2 gap-y-1 text-[15px] font-semibold">
                <Button
                  variant="link"
                  className="h-auto min-w-0 cursor-text p-0 text-left text-[15px] font-semibold wrap-anywhere whitespace-normal"
                  disabled={pending}
                  aria-label={`重命名 ${name}`}
                  onClick={event => {
                    if (event.detail !== 1) setEdit(id)
                  }}
                >
                  {name}
                </Button>
                {synced && (
                  <Badge variant="outline" className="font-normal text-muted-foreground">
                    可同步
                  </Badge>
                )}
              </ItemTitle>
              <ItemDescription className="flex flex-wrap gap-x-2 gap-y-0 text-[13px] leading-5 text-pretty">
                <span>{used}</span>
                <span className="max-[374px]:hidden" aria-hidden="true">
                  ·
                </span>
                <span className="max-[374px]:w-full">{added}添加</span>
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <DropdownMenu
                onOpenChange={v => {
                  if (v) skipFocus.current = false
                }}
              >
                <DropdownMenuTrigger asChild>
                  <Button
                    disabled={pending}
                    ref={trigger}
                    id={`manage-${id}`}
                    aria-label={`管理 ${name}`}
                    size="icon"
                    variant="ghost"
                    className="max-sm:size-10"
                  >
                    <Ellipsis aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  data-ui-theme="site"
                  align="end"
                  onCloseAutoFocus={e => {
                    if (skipFocus.current) e.preventDefault()
                  }}
                >
                  <DropdownMenuGroup>
                    <DropdownMenuItem
                      onSelect={() => {
                        skipFocus.current = true
                        setEdit(id)
                      }}
                    >
                      <Pencil aria-hidden="true" />
                      重命名
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => {
                        skipFocus.current = true
                        remove()
                      }}
                    >
                      <Trash2 aria-hidden="true" />
                      移除
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </ItemActions>
          </>
        )}
      </Item>
    </li>
  )
}
