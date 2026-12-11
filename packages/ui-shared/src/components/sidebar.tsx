'use client'

// Adapted from shadcn/ui Base Nova and sidebar-07. See THIRD_PARTY_LICENSES.md.
import { mergeProps } from '@base-ui/react/merge-props'
import { Tooltip } from '@base-ui/react/tooltip'
import { useRender } from '@base-ui/react/use-render'
import { cn } from 'cn'
import {
  type ComponentProps,
  type CSSProperties,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
} from 'react'
import { Button } from './button.js'
import { Sheet, SheetContent, SheetTitle } from './sheet.js'

const SIDEBAR_COOKIE_NAME = 'sidebar_state'
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7
const SIDEBAR_WIDTH = '16rem'
const SIDEBAR_WIDTH_MOBILE = '18rem'
const SIDEBAR_WIDTH_ICON = '3rem'
const SIDEBAR_KEYBOARD_SHORTCUT = 'b'

interface SidebarState {
  open: boolean
  setOpen: (open: boolean) => void
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  isMobile: boolean
  toggleSidebar: () => void
  panelId: string
  theme?: string
}

const SidebarContext = createContext<SidebarState | null>(null)

function useSidebar() {
  const context = useContext(SidebarContext)
  if (!context) throw new Error('Sidebar components require a SidebarProvider')
  return context
}

function SidebarProvider({
  defaultOpen = true,
  open: openProp,
  onOpenChange,
  'data-ui-theme': theme,
  className,
  style,
  children,
  ...props
}: ComponentProps<'div'> & {
  'data-ui-theme'?: string
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [localOpen, setLocalOpen] = useState(defaultOpen)
  const [openMobile, setOpenMobile] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const panelId = useId()
  const open = openProp ?? localOpen

  const setOpen = useCallback(
    (next: boolean) => {
      if (onOpenChange) onOpenChange(next)
      else setLocalOpen(next)
      // biome-ignore lint/suspicious/noDocumentCookie: matching the shadcn sidebar state cookie
      document.cookie = `${SIDEBAR_COOKIE_NAME}=${next}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`
    },
    [onOpenChange],
  )

  useEffect(() => {
    const media = window.matchMedia('(width < 48rem)')
    const update = () => {
      setIsMobile(media.matches)
      if (!media.matches) setOpenMobile(false)
    }
    media.addEventListener('change', update)
    update()
    return () => media.removeEventListener('change', update)
  }, [])

  const toggleSidebar = useCallback(() => {
    if (isMobile) setOpenMobile(value => !value)
    else setOpen(!open)
  }, [isMobile, open, setOpen])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        toggleSidebar()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [toggleSidebar])

  return (
    <SidebarContext.Provider
      value={{ open, setOpen, openMobile, setOpenMobile, isMobile, toggleSidebar, panelId, theme }}
    >
      <Tooltip.Provider delay={0}>
        <div
          {...props}
          data-slot="sidebar-wrapper"
          data-ui-theme={theme}
          style={
            { '--sidebar-width': SIDEBAR_WIDTH, '--sidebar-width-icon': SIDEBAR_WIDTH_ICON, ...style } as CSSProperties
          }
          className={cn('group/sidebar-wrapper flex min-h-svh w-full', className)}
        >
          {children}
        </div>
      </Tooltip.Provider>
    </SidebarContext.Provider>
  )
}

function Sidebar({
  'aria-label': label = 'Sidebar',
  'data-ui-theme': theme,
  collapsible = 'icon',
  className,
  children,
  ...props
}: Omit<ComponentProps<'aside'>, 'id'> & {
  'data-ui-theme'?: string
  collapsible?: 'icon'
}) {
  const { open, isMobile, openMobile, setOpenMobile, panelId } = useSidebar()

  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          id={panelId}
          side="left"
          closeLabel={false}
          finalFocus={false}
          data-ui-theme={theme}
          data-mobile="true"
          style={{ '--sidebar-width': SIDEBAR_WIDTH_MOBILE } as CSSProperties}
          className="w-(--sidebar-width) max-w-full bg-sidebar p-0 text-sidebar-foreground"
        >
          <SheetTitle className="sr-only">{label}</SheetTitle>
          <aside
            {...props}
            aria-label={label}
            data-sidebar="sidebar"
            data-slot="sidebar"
            data-mobile="true"
            className={cn('flex h-full min-h-0 w-full flex-col', className)}
          >
            {children}
          </aside>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <aside
      id={panelId}
      {...props}
      aria-label={label}
      data-slot="sidebar"
      data-ui-theme={theme}
      data-state={open ? 'expanded' : 'collapsed'}
      data-side="left"
      data-variant="sidebar"
      data-collapsible={open ? '' : collapsible}
      className="group peer hidden text-sidebar-foreground md:block"
    >
      <div
        data-slot="sidebar-gap"
        className="relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-linear motion-reduce:transition-none group-data-[collapsible=icon]:w-(--sidebar-width-icon)"
      />
      <div
        data-slot="sidebar-container"
        className="fixed inset-y-0 left-0 z-10 hidden box-border h-svh w-(--sidebar-width) border-0 border-r border-solid border-sidebar-border transition-[left,right,width] duration-200 ease-linear motion-reduce:transition-none group-data-[collapsible=icon]:w-(--sidebar-width-icon) md:flex"
      >
        <div
          data-sidebar="sidebar"
          data-slot="sidebar-inner"
          className={cn('flex h-full w-full flex-col bg-sidebar', className)}
        >
          {children}
        </div>
      </div>
    </aside>
  )
}

function SidebarTrigger({ className, onClick, ...props }: ComponentProps<typeof Button>) {
  const { open, openMobile, isMobile, panelId, toggleSidebar } = useSidebar()
  const classes =
    'box-border rounded-md border-0 p-0 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground aria-expanded:not-hover:bg-transparent aria-expanded:hover:text-sidebar-accent-foreground active:not-aria-[haspopup]:translate-y-0'
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={isMobile || !open ? 'Open sidebar' : 'Collapse sidebar'}
      aria-expanded={isMobile ? openMobile : open}
      aria-controls={!isMobile || openMobile ? panelId : undefined}
      aria-haspopup={isMobile ? 'dialog' : undefined}
      {...props}
      data-sidebar="trigger"
      data-slot="sidebar-trigger"
      className={typeof className === 'function' ? state => cn(classes, className(state)) : cn(classes, className)}
      onClick={event => {
        onClick?.(event)
        if (event.defaultPrevented) return
        toggleSidebar()
      }}
    >
      <svg
        aria-hidden="true"
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M9 3v18" />
      </svg>
    </Button>
  )
}

function SidebarRail({ className, ...props }: ComponentProps<'button'>) {
  const { open, toggleSidebar } = useSidebar()
  return (
    <button
      type="button"
      data-slot="sidebar-rail"
      data-sidebar="rail"
      aria-label="Toggle sidebar"
      tabIndex={-1}
      onClick={toggleSidebar}
      className={cn(
        'absolute inset-y-0 -right-4 z-20 hidden w-4 -translate-x-1/2 border-0 bg-transparent p-0 transition-all ease-linear after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] hover:after:bg-sidebar-border md:flex',
        open ? 'cursor-w-resize' : 'cursor-e-resize',
        className,
      )}
      {...props}
    />
  )
}

function SidebarInset({ className, ...props }: ComponentProps<'main'>) {
  return (
    <main
      data-slot="sidebar-inset"
      className={cn('relative flex w-full min-w-0 flex-1 flex-col bg-background', className)}
      {...props}
    />
  )
}

function SidebarHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-header"
      data-sidebar="header"
      className={cn('flex flex-col gap-2 p-2', className)}
      {...props}
    />
  )
}

function SidebarContent({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-content"
      data-sidebar="content"
      className={cn(
        'flex min-h-0 flex-1 flex-col gap-2 overflow-auto group-data-[collapsible=icon]:overflow-hidden',
        className,
      )}
      {...props}
    />
  )
}

function SidebarFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-footer"
      data-sidebar="footer"
      className={cn('flex flex-col gap-2 p-2', className)}
      {...props}
    />
  )
}

function SidebarGroup({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      data-slot="sidebar-group"
      data-sidebar="group"
      className={cn('relative box-border flex w-full min-w-0 flex-col p-2', className)}
      {...props}
    />
  )
}

function SidebarGroupLabel({ className, ...props }: ComponentProps<'h2'>) {
  return (
    <h2
      data-slot="sidebar-group-label"
      data-sidebar="group-label"
      className={cn(
        'm-0 flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70 ring-sidebar-ring outline-hidden transition-[margin,opacity] duration-200 ease-linear focus-visible:ring-2 motion-reduce:transition-none [&>svg]:size-4 [&>svg]:shrink-0',
        'group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0',
        className,
      )}
      {...props}
    />
  )
}

function SidebarMenu({ className, ...props }: ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="sidebar-menu"
      data-sidebar="menu"
      className={cn('m-0 flex w-full min-w-0 list-none flex-col gap-1 p-0', className)}
      {...props}
    />
  )
}

function SidebarMenuItem({ className, ...props }: ComponentProps<'li'>) {
  return (
    <li
      data-slot="sidebar-menu-item"
      data-sidebar="menu-item"
      className={cn('group/menu-item relative', className)}
      {...props}
    />
  )
}

function SidebarMenuButton({
  render,
  isActive = false,
  size = 'default',
  tooltip,
  className,
  ...props
}: useRender.ComponentProps<'button'> &
  ComponentProps<'button'> & { isActive?: boolean; size?: 'default' | 'lg' | 'sm'; tooltip?: string }) {
  const sidebar = useContext(SidebarContext)
  const tooltipEnabled = Boolean(sidebar && !sidebar.open && !sidebar.isMobile)
  const button = useRender({
    defaultTagName: 'button',
    render: tooltip ? <Tooltip.Trigger disabled={!tooltipEnabled} render={render} /> : render,
    state: { slot: 'sidebar-menu-button', sidebar: 'menu-button', size, active: isActive },
    props: mergeProps<'button'>(
      {
        className: cn(
          'peer/menu-button group/menu-button box-border flex w-full items-center gap-2 overflow-hidden rounded-md border-0 bg-transparent p-2 text-left font-sans text-sm text-sidebar-foreground no-underline ring-sidebar-ring outline-hidden transition-[width,height,padding] group-has-data-[sidebar=menu-action]/menu-item:pr-8 group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-open:hover:bg-sidebar-accent data-open:hover:text-sidebar-accent-foreground data-active:bg-sidebar-accent data-active:font-medium data-active:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&>span:last-child]:truncate',
          size === 'lg' && 'h-12 group-data-[collapsible=icon]:p-0!',
          size === 'sm' && 'h-7 text-xs',
          size === 'default' && 'h-8',
          className,
        ),
      },
      props,
    ),
  })

  if (!tooltip) return button

  return (
    <Tooltip.Root>
      {button}
      <Tooltip.Portal>
        <Tooltip.Positioner align="center" side="right" sideOffset={4} className="isolate z-50">
          <Tooltip.Popup
            role="tooltip"
            data-slot="tooltip-content"
            data-ui-theme={sidebar?.theme ?? 'site'}
            hidden={!tooltipEnabled}
            className={cn(
              'inline-flex w-fit max-w-xs items-center rounded-md bg-foreground px-3 py-1.5 text-xs text-background',
              !tooltipEnabled && 'hidden',
            )}
          >
            {tooltip}
            <Tooltip.Arrow className="-left-1 size-2.5 rotate-45 rounded-[2px] bg-foreground" />
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

function SidebarMenuAction({
  render,
  className,
  showOnHover = false,
  ...props
}: useRender.ComponentProps<'button'> & ComponentProps<'button'> & { showOnHover?: boolean }) {
  return useRender({
    defaultTagName: 'button',
    render,
    state: { slot: 'sidebar-menu-action', sidebar: 'menu-action' },
    props: mergeProps<'button'>(
      {
        type: 'button',
        className: cn(
          'absolute top-1.5 right-1 flex aspect-square w-5 items-center justify-center rounded-md border-0 bg-transparent p-0 text-sidebar-foreground ring-sidebar-ring outline-hidden transition-transform peer-hover/menu-button:text-sidebar-accent-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0',
          'after:absolute after:-inset-2 md:after:hidden',
          'peer-data-[size=sm]/menu-button:top-1 peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-2.5 group-data-[collapsible=icon]:hidden',
          showOnHover &&
            'group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 peer-data-active/menu-button:text-sidebar-accent-foreground data-popup-open:opacity-100 md:opacity-0',
          className,
        ),
      },
      props,
    ),
  })
}

function SidebarMenuSub({ className, ...props }: ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="sidebar-menu-sub"
      data-sidebar="menu-sub"
      className={cn(
        'mx-3.5 my-0 flex min-w-0 translate-x-px list-none flex-col gap-1 border-0 border-l border-solid border-sidebar-border px-2.5 py-0.5 group-data-[collapsible=icon]:hidden',
        className,
      )}
      {...props}
    />
  )
}

function SidebarMenuSubItem({ className, ...props }: ComponentProps<'li'>) {
  return (
    <li
      data-slot="sidebar-menu-sub-item"
      data-sidebar="menu-sub-item"
      className={cn('group/menu-sub-item relative', className)}
      {...props}
    />
  )
}

function SidebarMenuSubButton({
  className,
  render,
  size = 'md',
  isActive = false,
  ...props
}: useRender.ComponentProps<'a'> & ComponentProps<'a'> & { size?: 'sm' | 'md'; isActive?: boolean }) {
  return useRender({
    defaultTagName: 'a',
    render,
    state: { slot: 'sidebar-menu-sub-button', sidebar: 'menu-sub-button', size, active: isActive },
    props: mergeProps<'a'>(
      {
        className: cn(
          'box-border flex h-7 min-w-0 -translate-x-px items-center gap-2 overflow-hidden rounded-md px-2 text-sidebar-foreground no-underline ring-sidebar-ring outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground aria-disabled:pointer-events-none aria-disabled:opacity-50 data-active:bg-sidebar-accent data-active:text-sidebar-accent-foreground [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-sidebar-accent-foreground',
          size === 'sm' ? 'text-xs' : 'text-sm',
          'group-data-[collapsible=icon]:hidden',
          className,
        ),
      },
      props,
    ),
  })
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
}
