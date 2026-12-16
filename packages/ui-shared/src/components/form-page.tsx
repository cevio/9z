import { cn } from 'cn'
import type { LucideIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { FieldDescription } from './field.js'
import { SiteIcon } from './site-icon.js'

export function FormPage({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <main
      data-ui-theme="site"
      className="[body:has(&)]:m-0 box-border flex min-h-svh flex-col items-center justify-center bg-background p-6 text-foreground antialiased md:p-10"
    >
      <div data-slot="form-page" className={cn('w-full max-w-sm min-w-0', className)}>
        {children}
      </div>
    </main>
  )
}

export function FormPageHeader({
  icon: Icon = SiteIcon,
  title,
  children,
  ...heading
}: ComponentProps<'h1'> & { icon?: LucideIcon; title: string }) {
  return (
    <div data-slot="form-page-header" className="flex flex-col items-center gap-2 text-center">
      <div className="flex size-8 items-center justify-center" aria-hidden="true">
        <Icon className="size-6" />
      </div>
      <h1 className="m-0 text-xl font-bold" {...heading}>
        {title}
      </h1>
      {children && <FieldDescription className="wrap-anywhere">{children}</FieldDescription>}
    </div>
  )
}
