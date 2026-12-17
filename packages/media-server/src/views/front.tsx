'use client'
import { useState } from 'react'
import { Button } from '@9z/ui-shared/button'
import { Badge } from '@9z/ui-shared/badge'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@9z/ui-shared/empty'
import { Separator } from '@9z/ui-shared/separator'
import { MemberIdentity, SiteAvatar, SiteBrand } from '@9z/ui-shared/site-header'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@9z/ui-shared/dropdown-menu'
import CircleAlert from 'lucide-react/icons/circle-alert'
import LockKeyhole from 'lucide-react/icons/lock-keyhole'
import RefreshCw from 'lucide-react/icons/refresh-cw'
import LogOut from 'lucide-react/icons/log-out'
import Upload from 'lucide-react/icons/upload'
import Images from 'lucide-react/icons/images'
import Film from 'lucide-react/icons/film'
import Photo from 'lucide-react/icons/image'
import Tags from 'lucide-react/icons/tags'
import { viewPath, sections } from '../protocol/routes.js'
import type { FrontInput, ErrorPage, Member } from '../protocol/views.js'
import { Confirm, type Decision } from './controls.js'
import { RequestError } from './request.js'
import { useMediaSession } from './session.js'
import { Gallery, TagsPage } from './gallery.js'
import { UploadPage } from './upload.js'
const navigation = { library: Images, photos: Photo, videos: Film, tags: Tags }
function CurrentAccount({ account }: { account: Member }) {
  return (
    <div className="flex min-w-0 max-w-full items-center gap-2">
      <MemberIdentity name={account.name} email={account.email} avatarUrl={account.avatarUrl} />
    </div>
  )
}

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
      : input.manager
        ? '管理员账号不能使用个人媒体库。请使用已获授权的普通账号登录。'
        : '当前账号尚未开通媒体功能，请联系超级管理员授权。'
    : input.error === 404
      ? '文件可能已删除，或链接已失效。'
      : '请稍后重新尝试。'
  return (
    <main className="mx-auto max-w-xl">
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
          {denied && input.account && <CurrentAccount account={input.account} />}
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
    </main>
  )
}
export function Front({ input }: { input: FrontInput }) {
  const [decision, ask] = useState<Decision>()
  const { run, leave } = useMediaSession()
  const { account } = input
  function logout({ logoutHref }: Member) {
    ask({
      title: '退出登录？',
      text: '退出后会停止当前传输。未完成的上传可在 10 分钟内重新选择原文件继续。',
      accept: '退出登录',
      run: async () => {
        const { redirectTo } = await run(async signal => {
          const result = await fetch(logoutHref, { method: 'DELETE', signal })
          if (!result.ok) throw new RequestError(result.status, '退出失败，请重试')
          return result.json()
        })
        leave({ redirectTo })
      },
    })
  }
  return (
    <div
      data-ui-theme="site"
      className="mx-auto min-h-svh max-w-[1440px] bg-background px-4 pb-12 font-sans text-foreground sm:px-8 lg:px-[5%]"
    >
      <header className="@container/masthead flex flex-wrap items-center justify-between gap-3 py-4 md:py-5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <ButtonLink href="/" variant="ghost" className="h-auto min-w-0 px-0 whitespace-normal wrap-anywhere">
            <SiteBrand title={input.siteName} />
          </ButtonLink>
          <Separator orientation="vertical" className="data-[orientation=vertical]:h-4" />
          <span className="shrink-0 text-sm font-medium">个人媒体</span>
        </div>
        {'error' in input ? (
          account && (
            <Button variant="ghost" size="sm" onClick={() => logout(account)}>
              <LogOut data-icon="inline-start" />
              退出登录
            </Button>
          )
        ) : (
          <>
            <nav
              aria-label="个人媒体"
              className="order-3 flex w-full flex-wrap justify-between gap-1 md:order-2 md:w-auto md:gap-3"
            >
              {(Object.keys(navigation) as Array<keyof typeof navigation>).map(k => {
                const Icon = navigation[k]
                return (
                  <ButtonLink
                    key={k}
                    href={viewPath(k)}
                    aria-current={input.section === k ? 'page' : undefined}
                    variant={input.section === k ? 'secondary' : 'ghost'}
                    size="sm"
                    className="pointer-coarse:min-h-11"
                  >
                    <Icon data-icon="inline-start" />
                    {k === 'library' ? '全部' : sections[k]}
                  </ButtonLink>
                )
              })}
            </nav>
            <div className="order-2 flex items-center gap-1 sm:gap-3 md:order-3">
              <ButtonLink href={viewPath('upload')}>
                <Upload data-icon="inline-start" />
                上传
              </ButtonLink>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon" variant="ghost" aria-label="账号">
                    <SiteAvatar src={input.account.avatarUrl} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent data-ui-theme="site" align="end" className="w-60 max-w-[90vw]">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>
                      <CurrentAccount account={input.account} />
                    </DropdownMenuLabel>
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    {input.adminHref && (
                      <DropdownMenuItem asChild>
                        <a href={input.adminHref}>
                          <Images />
                          全部上传
                        </a>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => logout(input.account)}>
                      <LogOut />
                      退出登录
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </>
        )}
      </header>
      <Separator className="mb-6 md:mb-8" />
      {'error' in input ? (
        <Blocked input={input} />
      ) : input.section === 'upload' ? (
        <UploadPage initial={input.uploads} owner={input.access.userId} />
      ) : input.section === 'tags' && !input.id ? (
        <TagsPage tags={input.tags} />
      ) : (
        <Gallery page={input} />
      )}
      {decision && <Confirm decision={decision} close={() => ask(undefined)} />}
    </div>
  )
}
