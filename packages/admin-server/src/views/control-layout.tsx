'use client'

// Layout and sidebar menus adapted from the shadcn/ui sidebar-07 block.
import { AuthorizationScene, authCenter, authLogoutOperation } from '@9z/auth-center-shared/scene'
import { gatewayHomPath, normalizeGatewayViewPath } from '@9z/gateway-shared/paths'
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
import { Avatar, AvatarFallback, AvatarImage } from '@9z/ui-shared/avatar'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@9z/ui-shared/breadcrumb'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@9z/ui-shared/dropdown-menu'
import { Separator } from '@9z/ui-shared/separator'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@9z/ui-shared/sidebar'
import { SiteIcon } from '@9z/ui-shared/site-icon'
import { userCenterPagePath } from '@9z/user-center-shared'
import type { UserAccount } from '@9z/user-center-shared/users'
import BadgeCheck from 'lucide-react/icons/badge-check'
import ChevronsUpDown from 'lucide-react/icons/chevrons-up-down'
import LogOut from 'lucide-react/icons/log-out'
import UserRound from 'lucide-react/icons/user-round'
import { type ComponentProps, type ReactNode, useRef, useState } from 'react'
import './control-navigation.css'
import ControlNavigation, { overviewLabel } from './control-navigation.js'
import type { NavigationEntry } from './navigation-links.js'

const openMenu = 'data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground'
const profilePath = userCenterPagePath('profile')
const logoutQuery = new URLSearchParams({ scene: AuthorizationScene.Web })
const logoutPath = `${gatewayHomPath(authCenter, authLogoutOperation)}?${logoutQuery}`

interface ControlLayoutProps {
  overview: string
  account: UserAccount
  navigation: NavigationEntry[]
  activePath: string
  title?: string
  children?: ReactNode
}

function SiteMenu({ overview }: { overview: string }) {
  const { isMobile } = useSidebar()
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className={openMenu} aria-label="个人网站">
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <SiteIcon className="size-4" aria-hidden="true" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">个人网站</span>
                <span className="truncate text-xs">控制台</span>
              </div>
              <ChevronsUpDown className="ml-auto" aria-hidden="true" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            align="start"
            side={isMobile ? 'bottom' : 'right'}
            sideOffset={4}
            data-ui-theme="control"
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-xs text-muted-foreground">站点</DropdownMenuLabel>
              <DropdownMenuItem asChild className="gap-2 p-2">
                <a href={overview}>
                  <div className="flex size-6 items-center justify-center rounded-md border border-solid border-border">
                    <SiteIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  </div>
                  个人网站
                </a>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function AccountIdentity({ email, nick_name, avatar_url }: UserAccount) {
  const name = nick_name ?? email.split('@', 1)[0]
  return (
    <>
      <Avatar className="rounded-lg">
        {avatar_url && <AvatarImage className="rounded-lg" src={avatar_url} alt="" />}
        <AvatarFallback className="rounded-lg" aria-hidden="true">
          <UserRound className="size-4" />
        </AvatarFallback>
      </Avatar>
      <div className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">{name}</span>
        <span className="truncate text-xs">{email}</span>
      </div>
    </>
  )
}

function AccountMenu({ account }: { account: UserAccount }) {
  const { isMobile } = useSidebar()
  const accountTrigger = useRef<HTMLButtonElement>(null)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [logoutState, setLogoutState] = useState<'idle' | 'pending' | 'failed'>('idle')
  const loggingOut = logoutState === 'pending'

  function openConfirmation() {
    setLogoutState('idle')
    setConfirmLogout(true)
  }

  async function logout() {
    setLogoutState('pending')
    try {
      const response = await fetch(logoutPath, { method: 'DELETE' })
      if (!response.ok) {
        setLogoutState('failed')
        return
      }
      const { redirectTo }: { redirectTo: string } = await response.json()
      window.location.replace(redirectTo)
    } catch {
      setLogoutState('failed')
    }
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton ref={accountTrigger} size="lg" className={openMenu} aria-label="账户菜单">
              <AccountIdentity {...account} />
              <ChevronsUpDown className="ml-auto size-4" aria-hidden="true" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={isMobile ? 'bottom' : 'right'}
            align="end"
            sideOffset={4}
            data-ui-theme="control"
            onCloseAutoFocus={event => {
              if (confirmLogout) event.preventDefault()
            }}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                  <AccountIdentity {...account} />
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <a href={profilePath}>
                  <BadgeCheck aria-hidden="true" />
                  修改个人信息
                </a>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem aria-haspopup="dialog" onSelect={openConfirmation}>
                <LogOut aria-hidden="true" />
                退出登录
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <AlertDialog
          open={confirmLogout}
          onOpenChange={open => {
            if (!loggingOut) setConfirmLogout(open)
          }}
        >
          <AlertDialogContent
            data-ui-theme="control"
            onCloseAutoFocus={event => {
              event.preventDefault()
              accountTrigger.current?.focus()
            }}
            aria-busy={loggingOut}
          >
            <AlertDialogHeader>
              <AlertDialogTitle className="m-0">退出登录？</AlertDialogTitle>
              <AlertDialogDescription className="m-0">退出后需要重新登录才能访问后台。</AlertDialogDescription>
            </AlertDialogHeader>
            {logoutState === 'failed' && (
              <Alert variant="destructive">
                <AlertDescription>退出登录失败，请重试。</AlertDescription>
              </Alert>
            )}
            <AlertDialogFooter className="border-border [--ring:var(--primary)]">
              <AlertDialogCancel disabled={loggingOut}>取消</AlertDialogCancel>
              <AlertDialogAction
                disabled={loggingOut}
                onClick={event => {
                  event.preventDefault()
                  void logout()
                }}
              >
                {loggingOut ? '正在退出…' : '确认退出'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function AppSidebar({
  overview,
  account,
  ...navigation
}: ComponentProps<typeof ControlNavigation> & { account: UserAccount }) {
  return (
    <Sidebar collapsible="icon" aria-label="控制台导航" data-ui-theme="control">
      <SidebarHeader>
        <SiteMenu overview={overview} />
      </SidebarHeader>
      <SidebarContent>
        <ControlNavigation overview={overview} {...navigation} />
      </SidebarContent>
      <SidebarFooter>
        <AccountMenu account={account} />
      </SidebarFooter>
      <SidebarRail aria-label="切换侧栏" title="切换侧栏" />
    </Sidebar>
  )
}

export function ControlLayout({ overview, account, navigation, activePath, title, children }: ControlLayoutProps) {
  const overviewCurrent = activePath === overview
  const matchesPath = (href: string) => normalizeGatewayViewPath(href) === activePath
  const activeEntry = overviewCurrent
    ? undefined
    : navigation.find(entry =>
        'children' in entry ? entry.children.some(link => matchesPath(link.href)) : matchesPath(entry.href),
      )
  const activeGroup = activeEntry && 'children' in activeEntry ? activeEntry : undefined
  const activeLink = activeGroup ? activeGroup.children.find(link => matchesPath(link.href)) : activeEntry

  return (
    <SidebarProvider data-site-layout="control" data-ui-theme="control" className="font-sans text-foreground">
      <AppSidebar
        overview={overview}
        account={account}
        items={navigation}
        overviewCurrent={overviewCurrent}
        activeId={activeLink?.id}
        activeGroupId={activeGroup?.id}
      />
      <SidebarInset aria-labelledby="control-page">
        <h1 className="sr-only">控制台</h1>
        <header className="flex h-16 shrink-0 items-center gap-2 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12">
          <div className="flex items-center gap-2 px-4">
            <SidebarTrigger aria-label="切换侧栏" className="-ml-1" />
            <Separator orientation="vertical" aria-hidden="true" className="mr-2 data-[orientation=vertical]:h-4" />
            <Breadcrumb aria-label="面包屑">
              <BreadcrumbList>
                <BreadcrumbItem className="hidden md:block">
                  <BreadcrumbLink href={overview}>控制台</BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden md:block" />
                {activeGroup && (
                  <>
                    <BreadcrumbItem className="hidden md:block">{activeGroup.title}</BreadcrumbItem>
                    <BreadcrumbSeparator className="hidden md:block" />
                  </>
                )}
                <BreadcrumbItem>
                  <BreadcrumbPage id="control-page">{title ?? overviewLabel}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </header>
        <div id="control-content" className="flex flex-1 flex-col gap-4 p-4 pt-0">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
