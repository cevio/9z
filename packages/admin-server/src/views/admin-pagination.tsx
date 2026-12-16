'use client'

import { adminPageSizes } from '@9z/admin-shared/pagination'
import { splitRequestTarget } from '@9z/gateway-shared/paths'
import { Button } from '@9z/ui-shared/button'
import { Pagination, PaginationContent, PaginationItem, PaginationLink } from '@9z/ui-shared/pagination'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@9z/ui-shared/select'
import ChevronLeft from 'lucide-react/icons/chevron-left'
import ChevronRight from 'lucide-react/icons/chevron-right'
import Ellipsis from 'lucide-react/icons/ellipsis'
import type { ReactNode } from 'react'

type Props = {
  label: string
  page: number
  pageSize: number
  total: number
} & ({ target: string } | { onPageChange: (page: number) => void })

function pageLinks(page: number, last: number) {
  if (last <= 7) return Array.from({ length: last }, (_, index) => index + 1)
  if (page <= 4) return [1, 2, 3, 4, 5, 'end', last]
  if (page >= last - 3) return [1, 'start', last - 4, last - 3, last - 2, last - 1, last]
  return [1, 'start', page - 1, page, page + 1, 'end', last]
}

function address(target: string, page: number, limit?: string) {
  const { path, params } = splitRequestTarget(target)
  params.set('page', String(page))
  if (limit) params.set('limit', limit)
  return `${path}?${params}`
}

export function AdminPagination(props: Props) {
  const { page, pageSize, total, label } = props
  const last = Math.max(1, Math.ceil(total / pageSize))
  if (!total && page === 1) return null
  function link(to: number, text: string, children: ReactNode, rel?: 'prev' | 'next') {
    const active = to === page
    const disabled = to < 1 || to > last
    const common = {
      'aria-label': text,
      title: text,
      variant: active ? 'outline' : 'ghost',
      size: 'icon-sm',
      className: 'w-auto min-w-8 px-1.5 tabular-nums max-sm:min-h-10 max-sm:min-w-10',
      children,
    } as const
    if (disabled) return <Button {...common} disabled />
    if ('target' in props)
      return <PaginationLink {...common} href={address(props.target, to)} rel={rel} isActive={active} />
    return <Button {...common} aria-current={active ? 'page' : undefined} onClick={() => props.onPageChange(to)} />
  }
  return (
    <div className="@container/pager flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm">
      <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
        <span>共 {total} 条</span>
        {'target' in props && (
          <Select
            value={String(pageSize)}
            onValueChange={value => window.location.assign(address(props.target, 1, value))}
          >
            <SelectTrigger
              size="sm"
              aria-label="每页条数"
              className="gap-1 px-2 text-xs text-foreground max-sm:min-h-10"
            >
              <SelectValue>每页 {pageSize} 条</SelectValue>
            </SelectTrigger>
            <SelectContent data-ui-theme="control" position="popper" align="start" className="min-w-24">
              {Array.from(new Set([...adminPageSizes, pageSize]))
                .sort((a, b) => a - b)
                .map(size => (
                  <SelectItem key={size} value={String(size)}>
                    {size} 条
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {(last > 1 || page > 1) && (
        <Pagination aria-label={label} className="mx-0 w-auto">
          <PaginationContent className="flex-wrap">
            <PaginationItem>
              {link(Math.min(page - 1, last), '上一页', <ChevronLeft aria-hidden />, 'prev')}
            </PaginationItem>
            {pageLinks(page, last).map(value => (
              <PaginationItem key={value} className="@max-[26rem]/pager:hidden">
                {typeof value === 'number' ? (
                  link(value, `第 ${value} 页`, value)
                ) : (
                  <span className="flex size-8 items-center justify-center text-muted-foreground" aria-hidden>
                    <Ellipsis className="size-4" />
                  </span>
                )}
              </PaginationItem>
            ))}
            <PaginationItem className="text-xs tabular-nums @min-[26rem]/pager:hidden">
              {page > last ? link(last, `第 ${last} 页`, last) : `${page} / ${last}`}
            </PaginationItem>
            <PaginationItem>{link(page + 1, '下一页', <ChevronRight aria-hidden />, 'next')}</PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </div>
  )
}
