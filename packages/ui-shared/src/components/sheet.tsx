'use client'

// Adapted from shadcn/ui Base Nova. See THIRD_PARTY_LICENSES.md.
import { Dialog as SheetPrimitive } from '@base-ui/react/dialog'
import { cn } from 'cn'
import { Button } from './button.js'

function Sheet(props: SheetPrimitive.Root.Props) {
  return <SheetPrimitive.Root {...props} />
}

function SheetClose(props: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

const sheetSideClasses = {
  left: 'left-0 border-r data-ending-style:-translate-x-10 data-starting-style:-translate-x-10',
  right: 'right-0 border-l data-ending-style:translate-x-10 data-starting-style:translate-x-10',
}

function SheetContent({
  side = 'right',
  closeLabel = 'Close',
  className,
  children,
  ...props
}: SheetPrimitive.Popup.Props & { side?: keyof typeof sheetSideClasses; closeLabel?: string | false }) {
  const classes = cn(
    'fixed inset-y-0 z-50 box-border flex w-3/4 flex-col border-0 border-solid border-border bg-surface text-sm text-foreground shadow-lg outline-none transition-[opacity,translate] duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none sm:max-w-sm',
    sheetSideClasses[side],
  )
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Backdrop
        data-slot="sheet-overlay"
        className="fixed inset-0 z-50 bg-black/50 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none"
      />
      <SheetPrimitive.Popup
        data-slot="sheet-content"
        data-side={side}
        className={typeof className === 'function' ? state => cn(classes, className(state)) : cn(classes, className)}
        {...props}
      >
        {children}
        {closeLabel && (
          <SheetClose
            aria-label={closeLabel}
            render={<Button variant="ghost" className="absolute top-2.5 right-2.5 box-border size-11 cursor-pointer" />}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="m18 6-12 12M6 6l12 12" />
            </svg>
          </SheetClose>
        )}
      </SheetPrimitive.Popup>
    </SheetPrimitive.Portal>
  )
}

function SheetTitle(props: SheetPrimitive.Title.Props) {
  return <SheetPrimitive.Title data-slot="sheet-title" {...props} />
}

export { Sheet, SheetClose, SheetContent, SheetTitle }
