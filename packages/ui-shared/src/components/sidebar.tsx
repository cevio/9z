'use client'

// Adapted from shadcn/ui Base Nova. See THIRD_PARTY_LICENSES.md.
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

export { Sidebar, SidebarProvider, SidebarTrigger, useSidebar }
