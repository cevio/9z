'use client'

import { ButtonLink } from '@9z/ui-shared/button-link'
import { tabsListVariants } from '@9z/ui-shared/tabs'
import Film from 'lucide-react/icons/film'
import Photo from 'lucide-react/icons/image'
import Images from 'lucide-react/icons/images'
import Tags from 'lucide-react/icons/tags'
import Upload from 'lucide-react/icons/upload'
import type { ReactNode } from 'react'
import { sections, viewPath, type Section } from '../protocol/routes.js'

const navigation = [
  ['library', Images],
  ['photos', Photo],
  ['videos', Film],
  ['tags', Tags],
] as const

type ToolbarProps = {
  section: Section
  count?: string
  children?: ReactNode
}

export function MediaToolbar({ section, count, children }: ToolbarProps) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-2 gap-y-3">
      <nav aria-label="个人媒体" className={tabsListVariants({ className: 'h-10 max-[941px]:h-11' })}>
        {navigation.map(([key, Icon]) => (
          <ButtonLink
            key={key}
            href={viewPath(key)}
            aria-current={section === key ? 'page' : undefined}
            variant="ghost"
            size="sm"
            className="h-full text-foreground/60 transition-colors hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm has-[>svg]:px-3 max-[560px]:has-[>svg]:px-2 max-[380px]:has-[>svg]:px-1.5"
          >
            <Icon data-icon="inline-start" aria-hidden className="max-[540px]:hidden" />
            {sections[key]}
            {section === key && count && (
              <span className="hidden font-mono text-xs text-muted-foreground tabular-nums sm:inline">{count}</span>
            )}
          </ButtonLink>
        ))}
      </nav>
      {children && <div className="max-[941px]:order-3 max-[941px]:w-full min-[941px]:ml-auto">{children}</div>}
      {section !== 'upload' && (
        <ButtonLink
          href={viewPath('upload')}
          className="transition-colors pointer-coarse:min-h-11 max-[360px]:has-[>svg]:px-2"
        >
          <Upload data-icon="inline-start" />
          {sections.upload}
        </ButtonLink>
      )}
    </div>
  )
}
