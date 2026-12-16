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
  siteName,
  title,
  children,
  ...heading
}: ComponentProps<'h1'> & { icon?: LucideIcon; title: string; siteName?: string }) {
  return (
    <div data-slot="form-page-header" className="flex flex-col items-center gap-2 text-center">
      <div className="flex min-h-8 max-w-full items-center justify-center gap-2">
        <Icon aria-hidden="true" className="size-6 shrink-0" />
        {siteName && <span className="truncate text-base font-semibold tracking-tight">{siteName}</span>}
      </div>
      <h1 className="m-0 text-xl font-bold" {...heading}>
        {title}
      </h1>
      {children && <FieldDescription className="wrap-anywhere">{children}</FieldDescription>}
    </div>
  )
}
