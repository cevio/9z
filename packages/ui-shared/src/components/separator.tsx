'use client'

// Adapted from shadcn/ui Base Nova. See THIRD_PARTY_LICENSES.md.
import { Separator as SeparatorPrimitive } from '@base-ui/react/separator'
import { cn } from 'cn'

function Separator({ className, orientation = 'horizontal', ...props }: SeparatorPrimitive.Props) {
  const classes =
    'shrink-0 bg-border data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px'
  return (
    <SeparatorPrimitive
      data-slot="separator"
      orientation={orientation}
      className={typeof className === 'function' ? state => cn(classes, className(state)) : cn(classes, className)}
      {...props}
    />
  )
}

export { Separator }
