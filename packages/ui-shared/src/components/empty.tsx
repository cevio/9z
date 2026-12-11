// Adapted from shadcn/ui Base Nova. See THIRD_PARTY_LICENSES.md.
import { cn } from 'cn'
import type { ComponentProps } from 'react'

function Empty({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="empty"
      className={cn(
        'box-border flex w-full min-w-0 flex-1 flex-col items-center justify-center gap-4 rounded-xl border-0 border-dashed p-6 text-center text-balance',
        className,
      )}
      {...props}
    />
  )
}

function EmptyDescription({ className, ...props }: ComponentProps<'p'>) {
  return (
    <p
      data-slot="empty-description"
      className={cn(
        'm-0 text-sm/relaxed text-muted-foreground [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary',
        className,
      )}
      {...props}
    />
  )
}

export { Empty, EmptyDescription }
