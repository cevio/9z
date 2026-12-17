'use client'

import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@9z/ui-shared/avatar'
import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@9z/ui-shared/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@9z/ui-shared/dialog'
import { Separator } from '@9z/ui-shared/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@9z/ui-shared/tooltip'
import CalendarDays from 'lucide-react/icons/calendar-days'
import Settings2 from 'lucide-react/icons/settings-2'
import ShieldCheck from 'lucide-react/icons/shield-check'
import UserRound from 'lucide-react/icons/user-round'
import { userLevelNames, userLevels } from '@9z/user-center-shared'
import { LevelAction } from './admin-user-status.js'
import { useRef, useState } from 'react'
import type { AdminUserList } from '../models/user-profile.model.js'
import './admin-users-utilities.css'
import AdminUserScopes from './admin-user-scopes.js'
import { StatusAction, StatusLabel, useAdminUserStatus } from './admin-user-status.js'

interface AdminUserCardProps {
  user: AdminUserList['users'][number]
  isCurrentUser: boolean
}

const dateTime = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Shanghai',
})

function UserIdentity({ user, isCurrentUser, detail = false }: AdminUserCardProps & { detail?: boolean }) {
  const { avatar_url, nick_name, email } = user
  return (
    <>
      <Avatar className="size-11" aria-hidden="true">
        {avatar_url && <AvatarImage src={avatar_url} alt="" className="object-cover" />}
        <AvatarFallback className={isCurrentUser ? 'bg-primary text-primary-foreground' : 'text-foreground/75'}>
          <UserRound className="size-5" />
        </AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <CardTitle className="flex min-w-0 items-center gap-2">
          <span
            title={nick_name ?? undefined}
            className={`truncate ${detail ? 'text-lg font-semibold tracking-tight' : 'text-sm font-medium'} ${!nick_name ? 'text-muted-foreground' : ''}`}
          >
            {nick_name ?? '未填写'}
          </span>
          {isCurrentUser && (
            <Badge variant="outline" className="px-1.5 py-0">
              {detail ? '当前账号' : '我'}
            </Badge>
          )}
        </CardTitle>
        <CardDescription title={email} className={detail ? 'wrap-anywhere' : 'truncate text-xs'}>
          {email}
        </CardDescription>
      </div>
    </>
  )
}

function ManageButton({ email }: { email: string }) {
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <DialogTrigger asChild>
          <Button
            aria-label={`管理 ${email}`}
            variant="outline"
            size="icon-sm"
            className="relative cursor-pointer rounded-full shadow-none hover:border-foreground/45 hover:bg-background pointer-coarse:after:absolute pointer-coarse:after:-inset-[7px]"
          >
            <Settings2 aria-hidden="true" />
          </Button>
        </DialogTrigger>
      </TooltipTrigger>
      <TooltipContent data-ui-theme="control" sideOffset={6}>
        管理账号
      </TooltipContent>
    </Tooltip>
  )
}

export default function AdminUserCard({ user, isCurrentUser }: AdminUserCardProps) {
  const [level, setLevel] = useState(user.level)
  const status = useAdminUserStatus(user.id, user.forbidden)
  const heading = useRef<HTMLHeadingElement>(null)
  const [date, time] = dateTime.format(new Date(user.created_at)).split(' ')
  const role = (
    <span
      className={`flex items-center gap-1.5 whitespace-nowrap ${level !== userLevels.member ? 'font-medium' : 'text-muted-foreground'}`}
    >
      {level !== userLevels.member ? (
        <ShieldCheck className="size-4" aria-hidden="true" />
      ) : (
        <UserRound className="size-4" aria-hidden="true" />
      )}
      {userLevelNames[level]}
    </span>
  )
  const registered = (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
      <CalendarDays className="size-3.5" aria-hidden="true" />
      注册于
      <time dateTime={user.created_at} className="flex gap-2 whitespace-nowrap tabular-nums">
        <span>{date}</span> <span>{time}</span>
      </time>
    </span>
  )
  const error = status.error && (
    <Alert variant="destructive">
      <AlertDescription className="wrap-anywhere">{status.error}</AlertDescription>
    </Alert>
  )

  return (
    <Dialog>
      <Card as="section" aria-label={user.email} className="@container/tile min-w-0 gap-4 pt-5 pb-0 shadow-none">
        <CardHeader className="flex flex-row items-center gap-3 px-5 @max-[19rem]/tile:gap-2 @max-[19rem]/tile:px-4">
          <UserIdentity user={user} isCurrentUser={isCurrentUser} />
          <CardAction className="flex shrink-0 self-center">
            <ManageButton email={user.email} />
          </CardAction>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-3 px-5 @max-[19rem]/tile:px-4">
          <div className="flex items-center justify-between gap-2 text-[13px]">
            {role}
            <StatusLabel forbidden={status.forbidden} />
          </div>
          {error}
        </CardContent>
        <CardFooter className="mt-auto border-t px-5 py-3.5 @max-[19rem]/tile:px-4 [.border-t]:pt-3.5">
          {registered}
        </CardFooter>
      </Card>
      <DialogContent
        data-ui-theme="control"
        className="max-h-[92dvh] gap-5 overflow-y-auto p-5 max-[22rem]:px-3 sm:p-6 sm:pt-5 [&_[data-slot=dialog-close]]:flex [&_[data-slot=dialog-close]]:size-9 [&_[data-slot=dialog-close]]:items-center [&_[data-slot=dialog-close]]:justify-center"
        onOpenAutoFocus={event => {
          event.preventDefault()
          heading.current?.focus()
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle ref={heading} tabIndex={-1} className="leading-7 outline-none">
            账号管理
          </DialogTitle>
          <DialogDescription className="sr-only">{user.email}</DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-3 sm:grid sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-y-4">
          <div className="flex min-w-0 items-center gap-3 max-sm:w-full sm:col-span-2">
            <UserIdentity user={user} isCurrentUser={isCurrentUser} detail />
          </div>
          {!isCurrentUser && (
            <div className="max-sm:order-2 max-sm:ml-auto sm:col-start-3 sm:row-start-1">
              <StatusAction email={user.email} status={status} />
            </div>
          )}
          <div className="flex items-center gap-2 text-[13px] sm:col-start-1 sm:row-start-2 sm:gap-4">
            {role}
            <Separator orientation="vertical" className="data-[orientation=vertical]:h-3.5" />
            <StatusLabel forbidden={status.forbidden} />
          </div>
          <div className="flex max-sm:order-3 max-sm:w-full sm:col-span-2 sm:col-start-2 sm:row-start-2 sm:justify-self-end">
            {registered}
          </div>
        </div>
        {error}
        <Separator />
        {!isCurrentUser && level !== userLevels.superAdmin && (
          <LevelAction userId={user.id} email={user.email} level={level} onSaved={setLevel} />
        )}
        <AdminUserScopes userId={user.id} />
      </DialogContent>
    </Dialog>
  )
}
