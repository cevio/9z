'use client'

// Adapted from shadcn/ui Base Nova. See THIRD_PARTY_LICENSES.md.
import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { cn } from 'cn'
import {
  type ComponentProps,
  createContext,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { Button } from './button.js'
import { Sheet, SheetContent, SheetTitle } from './sheet.js'

interface SidebarState {
  open: boolean
  setOpen: (open: boolean) => void
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  isMobile: boolean
  toggleSidebar: () => void
  panelId: string
  trigger: RefObject<HTMLElement | null>
}

const SidebarContext = createContext<SidebarState | null>(null)

function useSidebar() {
  const context = useContext(SidebarContext)
  if (!context) throw new Error('Sidebar components require a SidebarProvider')
  return context
}

function SidebarProvider({
  defaultOpen = true,
  className,
  children,
  ...props
}: ComponentProps<'div'> & { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const [openMobile, setOpenMobile] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const panelId = useId()
  const trigger = useRef<HTMLElement>(null)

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

  function toggleSidebar() {
    if (isMobile) setOpenMobile(value => !value)
    else setOpen(value => !value)
  }

  return (
    <SidebarContext.Provider
      value={{ open, setOpen, openMobile, setOpenMobile, isMobile, toggleSidebar, panelId, trigger }}
    >
      <div
        {...props}
        data-slot="sidebar-wrapper"
        data-state={open ? 'expanded' : 'collapsed'}
        className={cn('group/sidebar flex min-h-svh w-full', className)}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  )
}

function Sidebar({
  'aria-label': label = 'Sidebar',
  'data-ui-theme': theme,
  collapsible = 'icon',
  closeLabel = 'Close sidebar',
  className,
  children,
  ...props
}: Omit<ComponentProps<'aside'>, 'id'> & {
  'data-ui-theme'?: string
  collapsible?: 'icon'
  closeLabel?: string | false
}) {
  const { open, isMobile, openMobile, setOpenMobile, panelId, trigger } = useSidebar()

  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          id={panelId}
          side="left"
          closeLabel={closeLabel}
          finalFocus={trigger}
          data-ui-theme={theme}
          className="w-[min(18rem,calc(100vw-2.5rem))] max-w-none bg-background"
        >
          <SheetTitle className="sr-only">{label}</SheetTitle>
          <aside
            {...props}
            aria-label={label}
            data-slot="sidebar"
            className={cn('flex h-full min-h-0 flex-col', className)}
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
      data-collapsible={open ? '' : collapsible}
      className={cn(
        'sticky top-0 hidden h-svh w-64 shrink-0 flex-col self-start box-border border-solid border-0 border-r border-border bg-background text-foreground transition-[width] duration-200 ease-linear motion-reduce:transition-none md:flex group-data-[state=collapsed]/sidebar:w-12',
        className,
      )}
    >
      {children}
    </aside>
  )
}

function SidebarTrigger({ className, onClick, ...props }: ComponentProps<typeof Button>) {
  const { open, openMobile, isMobile, panelId, toggleSidebar, trigger } = useSidebar()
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
      data-slot="sidebar-trigger"
      className={
        typeof className === 'function'
          ? state => cn('box-border cursor-pointer', className(state))
          : cn('box-border cursor-pointer', className)
      }
      onClick={event => {
        onClick?.(event)
        if (event.defaultPrevented) return
        trigger.current = event.currentTarget
        toggleSidebar()
      }}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M9 3v18" />
      </svg>
    </Button>
  )
}

function SidebarHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="sidebar-header" className={cn('flex flex-col gap-2 p-2', className)} {...props} />
}

function SidebarContent({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-content"
      className={cn('flex min-h-0 flex-1 flex-col overflow-auto', className)}
      {...props}
    />
  )
}

function SidebarFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="sidebar-footer" className={cn('flex flex-col gap-2 p-2', className)} {...props} />
}

function SidebarRail({ className, ...props }: ComponentProps<'button'>) {
  const { open, toggleSidebar } = useSidebar()
  return (
    <button
      type="button"
      data-slot="sidebar-rail"
      tabIndex={-1}
      onClick={toggleSidebar}
      className={cn(
        'absolute inset-y-0 -end-2 z-10 hidden w-4 border-none bg-transparent p-0 after:absolute after:inset-y-0 after:start-1/2 after:w-px hover:after:bg-border md:block',
        open ? 'cursor-w-resize' : 'cursor-e-resize',
        className,
      )}
      {...props}
    />
  )
}

function SidebarGroup({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section data-slot="sidebar-group" className={cn('relative flex min-w-0 flex-col p-2', className)} {...props} />
  )
}

function SidebarGroupLabel({ className, ...props }: ComponentProps<'h2'>) {
  return (
    <h2
      data-slot="sidebar-group-label"
      className={cn(
        'm-0 flex h-8 shrink-0 items-center px-2 text-xs font-medium text-muted-foreground md:group-data-[state=collapsed]/sidebar:hidden',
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
      className={cn('m-0 flex min-w-0 list-none flex-col gap-1 p-0', className)}
      {...props}
    />
  )
}

function SidebarMenuItem(props: ComponentProps<'li'>) {
  return <li data-slot="sidebar-menu-item" {...props} />
}

function SidebarMenuButton({
  render,
  isActive = false,
  size = 'default',
  className,
  ...props
}: useRender.ComponentProps<'button'> & ComponentProps<'button'> & { isActive?: boolean; size?: 'default' | 'lg' }) {
  // This slot also renders in separately built navigation, so it reads the sidebar state through CSS.
  return useRender({
    defaultTagName: 'button',
    render,
    state: { slot: 'sidebar-menu-button', active: isActive },
    props: mergeProps<'button'>(
      {
        className: cn(
          'box-border flex w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent text-start font-sans text-sm text-foreground no-underline outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50 data-active:bg-muted data-active:font-medium [&_svg]:size-4 [&_svg]:shrink-0 md:group-data-[state=collapsed]/sidebar:size-8',
          size === 'lg'
            ? 'h-12 px-2 md:group-data-[state=collapsed]/sidebar:p-0'
            : 'min-h-11 px-2 py-1 md:min-h-8 md:group-data-[state=collapsed]/sidebar:justify-center md:group-data-[state=collapsed]/sidebar:p-0',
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
      className={cn(
        'mx-3.5 my-0 flex min-w-0 translate-x-px list-none flex-col gap-1 border-0 border-s border-solid border-border px-2.5 py-0.5 md:group-data-[state=collapsed]/sidebar:hidden',
        className,
      )}
      {...props}
    />
  )
}

function SidebarMenuSubItem(props: ComponentProps<'li'>) {
  return <li data-slot="sidebar-menu-sub-item" {...props} />
}

function SidebarMenuSubButton({ className, ...props }: ComponentProps<'a'>) {
  return (
    <a
      data-slot="sidebar-menu-sub-button"
      className={cn(
        'box-border flex min-h-10 min-w-0 -translate-x-px items-center rounded-lg px-2 py-1 text-sm wrap-anywhere text-foreground no-underline outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 md:min-h-7',
        className,
      )}
      {...props}
    />
  )
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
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
