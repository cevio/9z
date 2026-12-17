'use client'

import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@9z/ui-shared/dialog'
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@9z/ui-shared/item'
import { Spinner } from '@9z/ui-shared/spinner'
import { Cross2Icon, DownloadIcon, ExternalLinkIcon, Link2Icon, ReloadIcon } from '@radix-ui/react-icons'
import { useEffect, useState } from 'react'
import { apiPath } from '../protocol/routes.js'
import type { ResourceEntry, ResourceProject } from '../protocol/schema.js'
import type { PublicEntry } from '../protocol/views.js'
import ResourceCover from './resource-cover.js'

function Entrances({ projectId, id }: { projectId: string; id: string }) {
  const [links, setLinks] = useState<ResourceEntry['links'] | null>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    fetch(apiPath('public/links'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId, id }),
      signal,
    })
      .then(async response => {
        if (!response.ok) throw new Error('Unavailable')
        const result = await response.json()
        if (!signal.aborted) setLinks(result.data)
      })
      .catch(() => {
        if (!signal.aborted) setLinks(null)
      })
    return () => controller.abort()
  }, [id, projectId])
  if (links === undefined) return <Spinner icon={ReloadIcon} className="mx-auto" />
  if (links === null)
    return (
      <p role="alert" className="text-destructive">
        入口暂时无法打开，请关闭后重试。
      </p>
    )
  return (
    <div className="flex flex-col gap-2.5">
      {links.map((link, index) => (
        <Item
          key={String(index) + link.label + link.url}
          asChild
          className="resource-entrance flex-nowrap gap-[13px] rounded-[12px] border-0 bg-[#f7f5fa] py-[15px] hover:outline hover:outline-[#d8ccd9]"
        >
          <a href={link.url} target="_blank" rel="noopener noreferrer">
            <ItemMedia
              className="size-8 rounded-[10px]"
              style={{
                background: ['#eee5ff', '#e5efff', '#e4f4f8'][index % 3],
                color: ['#7951bc', '#4476bc', '#3f8b9f'][index % 3],
              }}
            >
              <DownloadIcon aria-hidden className="size-[18px]" />
            </ItemMedia>
            <ItemContent className="min-w-0">
              <ItemTitle className="leading-[22px] font-semibold">{link.label}</ItemTitle>
              {link.description && (
                <ItemDescription className="line-clamp-none text-[12px] text-black/45">
                  {link.description}
                </ItemDescription>
              )}
            </ItemContent>
            <ExternalLinkIcon aria-hidden className="size-3.5 shrink-0 text-[#94889c]" />
          </a>
        </Item>
      ))}
    </div>
  )
}

export function ResourceDialog({
  project,
  entry,
  category,
  trigger,
  close,
  colors,
}: {
  project: ResourceProject
  entry: PublicEntry
  category?: string
  trigger: HTMLElement
  close: () => void
  colors: { icon: string; primary: string }
}) {
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close()
      }}
    >
      <DialogContent
        data-ui-theme="site"
        showCloseButton={false}
        className="resource-dialog inset-0 m-auto h-fit max-h-[calc(100dvh-32px)] w-[510px] max-w-[calc(100%-16px)] translate-none gap-[22px] overflow-y-auto rounded-[14px] border-0 bg-white px-6 py-5"
        onCloseAutoFocus={event => {
          event.preventDefault()
          trigger.focus({ preventScroll: true })
        }}
      >
        <DialogTitle className="pr-6 text-[16px] leading-6">选择一个入口，保存喜欢的资源</DialogTitle>
        <div className="flex items-center gap-[17px]">
          {project.supportsImages ? (
            <ResourceCover entry={entry} style={{ width: 76, flexShrink: 0, borderRadius: 8 }} />
          ) : (
            <span
              className="grid size-16 shrink-0 place-items-center rounded-[12px]"
              style={{ background: colors.icon, color: colors.primary }}
            >
              <Link2Icon aria-hidden className="size-8" />
            </span>
          )}
          <div className="flex min-w-0 flex-col gap-[9px]">
            <h3 className="text-[22px] leading-[1.333333] font-semibold">{entry.title}</h3>
            <div className="flex flex-wrap gap-1.5 pt-px">
              {category && (
                <Badge className="max-w-full rounded-[6px] bg-[#fff0f6] px-[7px] py-0 leading-5 font-normal text-[#c41d7f]">
                  {category}
                </Badge>
              )}
              {entry.badge && (
                <Badge className="max-w-full rounded-[6px] bg-[#f5f5f5] px-[7px] py-0 leading-5 font-normal text-inherit">
                  {entry.badge}
                </Badge>
              )}
            </div>
            <span className="text-[12px] text-black/45">{entry.description}</span>
          </div>
        </div>
        <Entrances projectId={project.id} id={entry.id} />
        <DialogDescription className="text-[11px] leading-[1.57142857] text-black/45">
          选择你常用的入口，前往获取资源。
        </DialogDescription>
        <DialogClose asChild>
          <Button variant="ghost" size="icon-sm" aria-label="关闭" className="absolute top-3 right-3 text-black/45">
            <Cross2Icon aria-hidden />
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}
