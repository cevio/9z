'use client'

import { AuthorizationScene, authCenter, authLogoutOperation, authStartLocation } from '@9z/auth-center-shared/scene'
import { gatewayHomPath } from '@9z/gateway-shared/paths'
import { userCenterPagePath } from '@9z/user-center-shared'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogHeader,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@9z/ui-shared/alert-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuGroup,
} from '@9z/ui-shared/dropdown-menu'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@9z/ui-shared/collapsible'
import { Spinner } from '@9z/ui-shared/spinner'
import Sun from 'lucide-react/icons/sun'
import Moon from 'lucide-react/icons/moon'
import Monitor from 'lucide-react/icons/monitor'
import Menu from 'lucide-react/icons/menu'
import { type ReactNode, useEffect, useState } from 'react'
import type { LinesData } from '../protocol/views.js'
import { blogPath } from '../protocol/routes.js'
import { BlogSearch } from './search.js'
import './blog.css'

const modes = { auto: '跟随系统', light: '浅色', dark: '深色' }
type Mode = keyof typeof modes

function Account({ access, path, dark }: Pick<LinesData, 'access' | 'path'> & { dark: boolean }) {
  const [status, setStatus] = useState<'idle' | 'pending' | 'failed'>('idle')
  const [confirmLogout, setConfirmLogout] = useState(false)
  const pending = status === 'pending'
  if (access === 'guest')
    return (
      <ButtonLink variant="outline" href={authStartLocation(AuthorizationScene.Web, path)}>
        登录
      </ButtonLink>
    )
  if (access === 'unavailable') return <span className="text-xs text-muted-foreground">登录状态不可用</span>
  async function logout() {
    setStatus('pending')
    try {
      const url =
        gatewayHomPath(authCenter, authLogoutOperation) +
        '?' +
        new URLSearchParams({ scene: AuthorizationScene.Web, returnTo: path })
      const response = await fetch(url, { method: 'DELETE' })
      if (!response.ok) throw new Error()
      window.location.replace((await response.json()).redirectTo)
    } catch {
      setStatus('failed')
    }
  }
  return (
    <>
      <ButtonLink variant="ghost" size="sm" href={userCenterPagePath('profile')}>
        个人资料
      </ButtonLink>
      <AlertDialog
        open={confirmLogout}
        onOpenChange={open => {
          if (pending) return
          if (open) setStatus('idle')
          setConfirmLogout(open)
        }}
      >
        <AlertDialogTrigger asChild>
          <Button size="sm" variant="ghost">
            退出
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent data-ui-theme="site" className={dark ? 'dark box-border' : 'box-border'}>
          <AlertDialogHeader>
            <AlertDialogTitle>退出登录？</AlertDialogTitle>
            <AlertDialogDescription>退出后可以继续阅读，评论和点赞需要重新登录。</AlertDialogDescription>
          </AlertDialogHeader>
          {status === 'failed' && <span role="alert">退出失败，请重试。</span>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={pending}
              onClick={event => {
                event.preventDefault()
                void logout()
              }}
            >
              {pending && <Spinner />}确认退出
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
export function Frame({
  site,
  navigation,
  access,
  path,
  children,
}: Pick<LinesData, 'site' | 'navigation' | 'access' | 'path'> & { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>('auto')
  const [systemDark, setSystemDark] = useState(false)
  useEffect(() => {
    const stored = localStorage.getItem('lines-appearance')
    if (stored === 'dark' || stored === 'light') setMode(stored)
    const media = matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const dark = mode === 'dark' || (mode === 'auto' && systemDark)
  const Icon = mode === 'auto' ? Monitor : dark ? Moon : Sun
  const links = [
    { title: '首页', href: blogPath() },
    { title: '归档', href: blogPath('archives') },
    ...navigation.map(p => ({ title: p.title, href: blogPath(`pages/${p.slug}`) })),
    { title: '友链', href: blogPath('friends') },
  ]
  const nav = (
    <nav aria-label="博客导航" className="flex flex-wrap gap-1">
      {links.map(({ title, href }) => {
        const active = href === path.split('?')[0]
        return (
          <ButtonLink
            key={href}
            href={href}
            variant={active ? 'secondary' : 'ghost'}
            aria-current={active ? 'page' : undefined}
          >
            {title}
          </ButtonLink>
        )
      })}
    </nav>
  )
  const footerLinks = new Map([...links, ...site.links].map(item => [item.href, item.title]))
  return (
    <div
      data-ui-theme="site"
      data-lines=""
      className={`${dark ? 'dark ' : ''}flex min-h-dvh flex-col bg-surface font-home text-foreground antialiased`}
    >
      <header className="sticky top-0 z-10 border-0 border-b border-solid border-border bg-surface">
        <Collapsible key={path} className="mx-auto w-[calc(100%-2.5rem)] max-w-[1280px] md:w-[calc(100%-4rem)]">
          <div className="flex items-center max-lg:min-h-16 max-lg:gap-2 lg:min-h-[76px] lg:gap-8">
            <a
              href="/"
              title="返回站点首页"
              className="flex min-w-0 items-center gap-2 text-xl font-semibold tracking-tight"
            >
              <span className="size-3 shrink-0 rounded-full bg-site-mark" />
              <span className="max-w-48 truncate">{site.name}</span>
            </a>
            <div className="max-lg:hidden">{nav}</div>
            <div className="ml-auto flex shrink-0 items-center gap-0.5">
              <BlogSearch key={path} dark={dark} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-lg" aria-label="切换主题" title={modes[mode]}>
                    <Icon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent data-ui-theme="site" className={dark ? 'dark' : ''}>
                  <DropdownMenuGroup>
                    {(Object.keys(modes) as Mode[]).map(value => (
                      <DropdownMenuItem
                        key={value}
                        onSelect={() => {
                          localStorage.setItem('lines-appearance', value)
                          setMode(value)
                        }}
                      >
                        {modes[value]}
                        {value === mode ? ' ✓' : ''}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <Account access={access} path={path} dark={dark} />
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="icon-lg" aria-label="展开导航" className="lg:hidden!">
                  <Menu />
                </Button>
              </CollapsibleTrigger>
            </div>
          </div>
          <CollapsibleContent className="pb-3 lg:hidden">{nav}</CollapsibleContent>
        </Collapsible>
      </header>
      <main className="mx-auto w-[calc(100%-2.5rem)] max-w-[1280px] grow pt-7 pb-16 wrap-anywhere md:w-[calc(100%-4rem)] md:pt-10">
        {children}
      </main>
      <footer className="border-0 border-t border-solid border-border py-6 text-sm text-muted-foreground">
        <div className="mx-auto flex w-[calc(100%-2.5rem)] max-w-[1280px] flex-wrap items-center justify-between gap-4 md:w-[calc(100%-4rem)]">
          <span>{site.footer || site.name}</span>
          <nav aria-label="站点导航" className="flex flex-wrap gap-4">
            {Array.from(footerLinks, ([href, title]) => (
              <a href={href} key={href}>
                {title}
              </a>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  )
}
