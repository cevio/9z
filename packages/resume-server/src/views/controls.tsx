'use client'
import type { ReactNode, ComponentProps } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import type { ResumeShare } from '../protocol/contracts.js'
type Overlay = { title: string; description: ReactNode; children: ReactNode; footer?: ReactNode; close: () => void }
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from '@9z/ui-shared/alert-dialog'
import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { Dialog, DialogContent, DialogHeader, DialogDescription, DialogTitle, DialogFooter } from '@9z/ui-shared/dialog'
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue, SelectGroup } from '@9z/ui-shared/select'
import { Sheet, SheetContent, SheetHeader, SheetFooter, SheetDescription, SheetTitle } from '@9z/ui-shared/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@9z/ui-shared/tooltip'
import { useEffect, useRef, useState } from 'react'
import LockKeyhole from 'lucide-react/icons/lock-keyhole'
import { statusOf } from './presentation.js'
export function useInteractive() {
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  return ready
}
export function Choice({
  value,
  onChange,
  items,
  label,
  className,
  disabled,
}: {
  value: string
  onChange: (v: string) => void
  items: string[][]
  label: string
  className?: string
  disabled?: boolean
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent data-ui-theme="site">
        <SelectGroup>
          {items.map(([id, text]) => (
            <SelectItem value={id} key={id}>
              {text}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
export function Action({ title, children, ...props }: ComponentProps<typeof Button> & { title: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={title} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent data-ui-theme="site">{title}</TooltipContent>
    </Tooltip>
  )
}
export function Panel({ title, description, children, footer, close }: Overlay) {
  return (
    <Sheet
      open
      onOpenChange={v => {
        if (!v) close()
      }}
    >
      <SheetContent data-ui-theme="site" className="w-full gap-0 sm:max-w-xl">
        <SheetHeader className="border-b px-5 py-5 sm:px-6">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5 text-sm sm:p-6">{children}</div>
        {footer && <SheetFooter className="flex-row justify-end border-t px-5 sm:px-6">{footer}</SheetFooter>}
      </SheetContent>
    </Sheet>
  )
}
export function Popup({ title, description, children, footer, close }: Overlay) {
  return (
    <Dialog
      open
      onOpenChange={v => {
        if (!v) close()
      }}
    >
      <DialogContent data-ui-theme="site" className="max-h-[90dvh] gap-5 overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="text-left">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        {footer && <DialogFooter className="flex-row flex-wrap justify-end">{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  )
}
export function Confirm({
  title,
  children,
  close,
  action,
  confirm,
  danger = true,
}: {
  title: string
  children: ReactNode
  close: () => void
  action: string
  confirm: () => void
  danger?: boolean
}) {
  const confirmed = useRef(false)
  return (
    <AlertDialog
      open
      onOpenChange={v => {
        if (!v && !confirmed.current) close()
      }}
    >
      <AlertDialogContent data-ui-theme="site">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription className="leading-6">{children}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            variant={danger ? 'destructive' : 'default'}
            onClick={() => {
              confirmed.current = true
              confirm()
            }}
          >
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
export function StatePage({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <main className="mx-auto mt-[14vh] flex max-w-lg flex-col items-center gap-4 px-5 text-center">
      <LockKeyhole className="size-7 text-muted-foreground" />
      <h1 className="text-2xl font-semibold">{title}</h1>
      <div className="text-sm text-muted-foreground">{children}</div>
      {action}
    </main>
  )
}
export function Status({ record }: { record: ResumeShare }) {
  const status = statusOf(record)
  const color =
    status === '有效'
      ? 'bg-emerald-50 text-emerald-800'
      : status === '已撤销'
        ? 'bg-amber-50 text-amber-900'
        : 'bg-muted text-muted-foreground'
  return (
    <Badge variant="secondary" className={color}>
      <span className="size-1.5 rounded-full bg-current" />
      {status}
    </Badge>
  )
}
export function RichText({ text }: { text?: string }) {
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[gfm]}
        skipHtml
        components={{
          a: ({ href, children }) =>
            /^https?:\/\//i.test(href || '') ? (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            ) : (
              children
            ),
          img: ({ alt, src }) =>
            typeof src === 'string' && /^https?:\/\//iu.test(src) ? (
              <img alt={alt ?? ''} src={src} loading="lazy" className="max-w-full" referrerPolicy="no-referrer" />
            ) : (
              <span>{alt}</span>
            ),
        }}
      >
        {text || ''}
      </Markdown>
    </div>
  )
}
