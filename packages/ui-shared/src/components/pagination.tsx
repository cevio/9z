// Adapted from shadcn/ui Base Nova. See THIRD_PARTY_LICENSES.md.
import { cn } from 'cn'
import type { ComponentProps } from 'react'
import { ButtonLink } from './button-link.js'

function Pagination({ className, ...props }: ComponentProps<'nav'>) {
  return (
    <nav
      aria-label="分页"
      data-slot="pagination"
      className={cn('mx-auto flex w-full justify-center', className)}
      {...props}
    />
  )
}

function PaginationContent({ className, ...props }: ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="pagination-content"
      className={cn('m-0 flex list-none items-center gap-0.5 p-0', className)}
      {...props}
    />
  )
}

function PaginationItem(props: ComponentProps<'li'>) {
  return <li data-slot="pagination-item" {...props} />
}

function PaginationLink({
  isActive,
  size = 'icon',
  variant = isActive ? 'outline' : 'ghost',
  ...props
}: ComponentProps<typeof ButtonLink> & { isActive?: boolean }) {
  return (
    <ButtonLink
      aria-current={isActive ? 'page' : undefined}
      data-slot="pagination-link"
      data-active={isActive}
      size={size}
      variant={variant}
      {...props}
    />
  )
}

export { Pagination, PaginationContent, PaginationItem, PaginationLink }
