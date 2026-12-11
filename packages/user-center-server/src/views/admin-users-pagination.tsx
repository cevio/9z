'use client'

import { Button } from '@9z/ui-shared/button'
import { Pagination, PaginationContent, PaginationItem, PaginationLink } from '@9z/ui-shared/pagination'
import './admin-users-utilities.css'

interface PaginationProps {
  page: number
  pageCount: number
  previousPath?: string
  nextPath?: string
}

function PageLink({ path, rel, title }: { path?: string; rel: 'prev' | 'next'; title: string }) {
  return path ? (
    <PaginationLink href={path} rel={rel} variant="outline" size="sm" className="rounded-md">
      {title}
    </PaginationLink>
  ) : (
    <Button type="button" variant="outline" size="sm" className="rounded-md" disabled>
      {title}
    </Button>
  )
}

export default function AdminUsersPagination({ page, pageCount, previousPath, nextPath }: PaginationProps) {
  return (
    <Pagination aria-label="用户列表分页" className="flex-wrap items-center justify-between gap-2">
      <span className="text-sm text-muted-foreground tabular-nums">
        第 {page} 页，共 {pageCount} 页
      </span>
      <PaginationContent className="gap-2">
        <PaginationItem>
          <PageLink path={previousPath} rel="prev" title="上一页" />
        </PaginationItem>
        <PaginationItem>
          <PageLink path={nextPath} rel="next" title="下一页" />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  )
}
