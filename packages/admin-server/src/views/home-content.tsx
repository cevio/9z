import { contributionKey, type HomeBlock } from '@9z/home-shared/home-layout'
import { HomeBlockView } from '@9z/home-shared/home-block'
import { SiteIntroduction } from '@9z/home-shared/site-intro'
import { Badge } from '@9z/ui-shared/badge'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@9z/ui-shared/item'
import { HomeContentView } from '@9z/home-shared/home-content'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import Link2 from 'lucide-react/icons/link-2'
import Puzzle from 'lucide-react/icons/puzzle'
import type { Row } from './home-arrangement.js'
import { useEditor } from './home-editor-state.js'

export const lastLink = (items: Row[], block: Row) =>
  block.kind === 'link' && items.length > 1 && items.at(-1) === block

export function ServiceBlock({ block }: { block: Extract<HomeBlock, { kind: 'rsc' }> }) {
  const { catalog } = useEditor()
  const entry = catalog.get(contributionKey(block))
  if (entry?.preview) return <HomeBlockView title={entry.title} data={entry.preview} preview />
  return (
    <Item variant="muted" className="box-border w-full flex-nowrap gap-3 py-5">
      <ItemMedia className="self-center! translate-y-0! rounded-lg bg-background p-2.5">
        <Puzzle className="size-5" aria-hidden="true" />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle>{entry?.title ?? block.id}</ItemTitle>
        <ItemDescription>{entry ? `由 ${block.namespace} 服务提供` : '已撤回，首页不展示'}</ItemDescription>
      </ItemContent>
      <Badge variant="outline" className="hidden @min-[25rem]/page:inline-flex">
        服务区块
      </Badge>
    </Item>
  )
}

export function BlockRead({ block, nested = false }: { block: Row; nested?: boolean }) {
  const { first, lead, info, settingsLink } = useEditor()
  switch (block.kind) {
    case 'site-intro':
      return (
        <div className="flex min-w-0 flex-col items-start gap-4">
          <ButtonLink
            variant="link"
            size="xs"
            {...settingsLink}
            title="前往站点设置（新标签页）"
            className="h-8 max-w-full gap-1.5 px-0 text-muted-foreground has-[>svg]:px-0"
          >
            <Link2 />
            站点介绍
            <ArrowUpRight aria-hidden className="size-3!" />
          </ButtonLink>
          {info ? (
            <SiteIntroduction site={info} first={block === first} newTab />
          ) : (
            <ButtonLink variant="outline" size="sm" {...settingsLink}>
              前往站点设置
              <ArrowUpRight />
            </ButtonLink>
          )}
        </div>
      )
    case 'heading':
    case 'image':
    case 'link':
    case 'paragraph':
      return <HomeContentView block={block} nested={nested} intro={lead.has(block)} inline />
    case 'rsc':
      return <ServiceBlock block={block} />
  }
}
