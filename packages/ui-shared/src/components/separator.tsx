'use client'

// Adapted from shadcn/ui Base Nova. See THIRD_PARTY_LICENSES.md.
import { Separator as SeparatorPrimitive } from '@base-ui/react/separator'
import { cn } from 'cn'

function Separator({ className, orientation = 'horizontal', ...props }: SeparatorPrimitive.Props) {
  const classes =
    'shrink-0 bg-border data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch'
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
