'use client'
import { useState } from 'react'
import { Button } from '@9z/ui-shared/button'
import { Badge } from '@9z/ui-shared/badge'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@9z/ui-shared/empty'
import { Separator } from '@9z/ui-shared/separator'
import { AccountMenu } from '@9z/home-shared/account-menu'
import { MemberIdentity, SiteMemberMenu, SitePageHeader } from '@9z/ui-shared/site-header'
import { DropdownMenuItem } from '@9z/ui-shared/dropdown-menu'
import CircleAlert from 'lucide-react/icons/circle-alert'
import LockKeyhole from 'lucide-react/icons/lock-keyhole'
import RefreshCw from 'lucide-react/icons/refresh-cw'
import LogOut from 'lucide-react/icons/log-out'
import Images from 'lucide-react/icons/images'
import { viewPath, pages } from '../protocol/routes.js'
import type { FrontInput, ErrorPage, Member } from '../protocol/views.js'
import { Confirm, useMenuFocus } from './controls.js'
import { RequestError } from './request.js'
import { useMediaSession } from './session.js'
import { Gallery, TagsPage } from './gallery.js'
import { UploadPage } from './upload.js'
import { MediaToolbar } from './toolbar.js'

function Blocked({ input }: { input: ErrorPage }) {
  const denied = input.error === 403
  const title = denied
    ? input.admin
      ? '你没有媒体后台访问权限'
      : '你没有媒体访问权限'
    : input.error === 404
      ? '找不到此文件'
      : input.error === 400
        ? '请求参数无效'
        : '媒体暂时不可用'
  const text = denied
    ? input.admin
      ? '只有超级管理员可以查看全部上传和管理用户授权。'
      : '当前账号尚未开通媒体功能，请联系超级管理员授权。'
    : input.error === 404
      ? '文件可能已删除，或链接已失效。'
      : '请稍后重新尝试。'
  return (
    <div className="mx-auto max-w-xl">
      <Empty className="min-h-[min(72dvh,760px)]">
        <EmptyHeader>
          <EmptyMedia variant="icon">{denied ? <LockKeyhole /> : <CircleAlert />}</EmptyMedia>
          <Badge variant="outline">{input.error}</Badge>
          <EmptyTitle>
            <h1>{title}</h1>
          </EmptyTitle>
          <EmptyDescription>{text}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          {denied && input.account && (
            <div className="flex min-w-0 max-w-full items-center gap-2">
              <MemberIdentity {...input.account} />
            </div>
          )}
          {input.error === 404 ? (
            <ButtonLink href={viewPath('library')}>回到媒体库</ButtonLink>
          ) : (
            <Button onClick={() => location.reload()}>
              <RefreshCw data-icon="inline-start" />
              {denied ? '重新检查权限' : '重新加载'}
            </Button>
          )}
        </EmptyContent>
      </Empty>
    </div>
  )
}

function MediaAccount({ account, adminHref }: { account: Member; adminHref?: string }) {
  const [confirm, setConfirm] = useState(false)
  const focus = useMenuFocus(confirm)
  const { run, leave } = useMediaSession()
  async function logout() {
    const { redirectTo } = await run(async signal => {
      const result = await fetch(account.logoutHref, { method: 'DELETE', signal })
      if (!result.ok) throw new RequestError(result.status, '退出失败，请重试')
      return result.json()
    })
    leave({ redirectTo })
  }
  return (
    <>
      <SiteMemberMenu
        label="账户菜单"
        name={account.name}
        email={account.email}
        avatarUrl={account.avatarUrl}
        profileHref={account.profileHref}
        triggerRef={focus.trigger}
        onCloseAutoFocus={focus.onMenuClose}
      >
        {adminHref && (
          <DropdownMenuItem asChild>
            <a href={adminHref}>
              <Images />
              {pages.uploads}
            </a>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem aria-haspopup="dialog" onSelect={() => setConfirm(true)}>
          <LogOut />
          退出登录
        </DropdownMenuItem>
      </SiteMemberMenu>
      {confirm && (
        <Confirm
          decision={{
            title: '退出登录？',
            text: '退出后会停止当前传输。未完成的上传可在 10 分钟内重新选择原文件继续。',
            accept: '确认退出',
            run: logout,
          }}
          close={() => setConfirm(false)}
          onCloseAutoFocus={focus.onDialogClose}
        />
      )}
    </>
  )
}

export function Front({ input }: { input: FrontInput }) {
  return (
    <div
      data-ui-theme="site"
      className="mx-auto min-h-svh max-w-[1440px] bg-background px-4 pb-12 font-home text-foreground antialiased sm:px-8 lg:px-[5%]"
    >
      <SitePageHeader
        title={input.siteName}
        links={input.links}
        currentPath={viewPath('library')}
        account={
          'error' in input ? (
            <AccountMenu account={input.account ?? { kind: 'unavailable' }} />
          ) : (
            <MediaAccount account={input.account} adminHref={input.adminHref} />
          )
        }
      />
      <Separator />
      <main id="main" tabIndex={-1} className="min-w-0 pt-4 outline-none sm:pt-5">
        {'error' in input ? (
          <Blocked input={input} />
        ) : input.section === 'upload' ? (
          <>
            <MediaToolbar section={input.section} />
            <UploadPage initial={input.uploads} owner={input.access.userId} />
          </>
        ) : input.section === 'tags' && !input.tagId ? (
          <TagsPage tags={input.tags} />
        ) : (
          <Gallery page={input} />
        )}
      </main>
    </div>
  )
}
