'use client'

import { Button } from '@9z/ui-shared/button'
import { Pagination, PaginationContent, PaginationItem, PaginationLink } from '@9z/ui-shared/pagination'
import ChevronLeft from 'lucide-react/icons/chevron-left'
import ChevronRight from 'lucide-react/icons/chevron-right'
import './admin-users-utilities.css'

interface PaginationProps {
  page: number
  pageCount: number
  previousPath?: string
  nextPath?: string
}

function PageLink({ path, rel }: { path?: string; rel: 'prev' | 'next' }) {
  const title = rel === 'prev' ? '上一页' : '下一页'
  const Icon = rel === 'prev' ? ChevronLeft : ChevronRight
  const props = {
    'aria-label': title,
    title,
    variant: 'outline',
    size: 'icon-sm',
    className: 'max-sm:size-11',
  } as const
  return (
    <PaginationItem>
      {path ? (
        <PaginationLink href={path} rel={rel} {...props}>
          <Icon aria-hidden="true" />
        </PaginationLink>
      ) : (
        <Button disabled {...props}>
          <Icon aria-hidden="true" />
        </Button>
      )}
    </PaginationItem>
  )
}

export default function AdminUsersPagination({ page, pageCount, previousPath, nextPath }: PaginationProps) {
  if (!previousPath && !nextPath) return null
  return (
    <Pagination aria-label="用户列表分页" className="flex-wrap items-center justify-between gap-1 pt-4">
      <span className="text-xs text-muted-foreground tabular-nums">
        第 {page} / {pageCount} 页
      </span>
      <PaginationContent>
        <PageLink path={previousPath} rel="prev" />
        <PageLink path={nextPath} rel="next" />
      </PaginationContent>
    </Pagination>
  )
}
