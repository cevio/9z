import { gatewayViewPath } from '@9z/gateway-shared/paths'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@9z/ui-shared/breadcrumb'
import { Separator } from '@9z/ui-shared/separator'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@9z/ui-shared/sidebar'
import { userCenterLoginEntry } from '@9z/user-center-shared'
import ChevronRight from 'lucide-react/icons/chevron-right'
import PanelsTopLeft from 'lucide-react/icons/panels-top-left'
import Users from 'lucide-react/icons/users'
import type { MouseEvent, ReactNode } from 'react'
import { adminNavigationService, adminOverviewPath } from './index.js'

export const adminLayoutId = 'control'

const overview = gatewayViewPath(adminNavigationService, adminOverviewPath)
const identityCopy = 'grid min-w-0 flex-1 leading-tight md:group-data-[state=collapsed]/sidebar:sr-only'

function ControlFrame({ navigation, children }: { navigation: ReactNode; children: ReactNode }) {
  const { open, setOpen, isMobile, openMobile, setOpenMobile } = useSidebar()
  const toggleLabel = isMobile ? (openMobile ? '关闭导航' : '打开导航') : open ? '收起侧栏' : '展开侧栏'

  function handleSidebarClick(event: MouseEvent<HTMLElement>) {
    if (!(event.target instanceof Element)) return
    if (isMobile) {
      if (event.target.closest('a[href]')) setOpenMobile(false)
      return
    }
    if (open) return
    const group = event.target.closest('button[data-slot="collapsible-trigger"]')
    if (!group) return

    // The independently built navigation keeps its disclosure state when the rail hides the submenu.
    if (group.getAttribute('aria-expanded') === 'true') event.stopPropagation()
    setOpen(true)
  }

  return (
    <>
      <a
        href="#control-content"
        className="sr-only z-20 rounded-lg bg-primary px-3 py-2 text-primary-foreground no-underline focus:not-sr-only focus:fixed focus:top-2 focus:start-2"
      >
        跳至正文
      </a>
      <Sidebar
        collapsible="icon"
        aria-label="控制台导航"
        closeLabel="关闭导航"
        data-ui-theme="site"
        className="font-sans text-sm text-foreground"
        onClickCapture={handleSidebarClick}
      >
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" render={<a href={overview} />} aria-label="控制台总览" title="控制台总览">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
                  <PanelsTopLeft aria-hidden="true" />
                </span>
                <span className={identityCopy}>
                  <span className="truncate font-medium">个人网站</span>
                  <span className="truncate text-xs text-muted-foreground">控制台</span>
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>{navigation}</SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                render={<a href={userCenterLoginEntry.path} />}
                aria-label="用户中心"
                title="用户中心"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
                  <Users aria-hidden="true" />
                </span>
                <span className={identityCopy}>
                  <span className="truncate font-medium">用户中心</span>
                  <span className="truncate text-xs text-muted-foreground">账号与资料</span>
                </span>
                <ChevronRight aria-hidden="true" className="md:group-data-[state=collapsed]/sidebar:hidden" />
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail aria-label={toggleLabel} title={toggleLabel} />
      </Sidebar>
      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        <h1 className="sr-only">控制台</h1>
        <header className="flex h-16 shrink-0 items-center gap-2 ps-3 pe-4 motion-safe:transition-[height] motion-safe:duration-200 md:group-data-[state=collapsed]/sidebar:h-12">
          <SidebarTrigger
            aria-label={toggleLabel}
            title={toggleLabel}
            className="relative rounded-lg aria-expanded:bg-transparent hover:aria-expanded:bg-muted max-md:before:absolute max-md:before:-inset-2"
          />
          <Separator orientation="vertical" className="me-2 h-4 data-vertical:self-center" />
          <Breadcrumb aria-label="面包屑">
            <BreadcrumbList className="m-0 list-none p-0">
              <BreadcrumbItem className="hidden md:inline-flex">
                <BreadcrumbLink href={overview} className="no-underline">
                  控制台
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="hidden md:list-item" />
              <BreadcrumbItem>
                <BreadcrumbPage id="control-page">总览</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </header>
        <main id="control-content" aria-labelledby="control-page" tabIndex={-1} className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </>
  )
}

export function controlLayout(views: readonly ReactNode[]): ReactNode {
  return (
    <SidebarProvider
      data-site-layout={adminLayoutId}
      data-ui-theme="site"
      className="font-sans text-sm text-foreground"
    >
      <ControlFrame navigation={views[0]}>{views.slice(1)}</ControlFrame>
    </SidebarProvider>
  )
}
