import { gatewayViewPath } from '@9z/gateway-shared/paths'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@9z/ui-shared/breadcrumb'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Separator } from '@9z/ui-shared/separator'
import { Sidebar, SidebarProvider, SidebarTrigger, useSidebar } from '@9z/ui-shared/sidebar'
import ChevronRight from 'lucide-react/icons/chevron-right'
import Globe from 'lucide-react/icons/globe'
import PanelsTopLeft from 'lucide-react/icons/panels-top-left'
import type { MouseEvent, ReactNode } from 'react'
import { adminNavigationService, adminOverviewPath } from './index.js'

export const adminLayoutId = 'control'

const overview = gatewayViewPath(adminNavigationService, adminOverviewPath)
const identity =
  'box-border flex h-12 w-full justify-start gap-2 px-2 text-start md:group-data-[state=collapsed]/sidebar:size-8 md:group-data-[state=collapsed]/sidebar:p-0'
const identityCopy = 'grid min-w-0 flex-1 gap-0.5 leading-tight md:group-data-[state=collapsed]/sidebar:sr-only'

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
      <Sidebar
        collapsible="icon"
        aria-label="控制台导航"
        closeLabel="关闭导航"
        data-ui-theme="site"
        className="font-sans text-sm text-foreground"
        onClickCapture={handleSidebarClick}
      >
        <div className="p-2">
          <ButtonLink href={overview} variant="ghost" className={identity} aria-label="控制台总览" title="控制台总览">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
              <PanelsTopLeft aria-hidden="true" />
            </span>
            <span className={identityCopy}>
              <span className="truncate">个人网站</span>
              <span className="truncate text-xs text-muted-foreground">控制台</span>
            </span>
          </ButtonLink>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">{navigation}</div>
        <div className="p-2">
          <ButtonLink href="/" variant="ghost" className={identity} aria-label="返回网站首页" title="返回网站首页">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
              <Globe aria-hidden="true" />
            </span>
            <span className={identityCopy}>返回网站首页</span>
            <ChevronRight aria-hidden="true" className="md:group-data-[state=collapsed]/sidebar:hidden" />
          </ButtonLink>
        </div>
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
                <BreadcrumbPage>总览</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </header>
        <main className="min-w-0 flex-1">{children}</main>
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
