import { contributionKey } from '@9z/home-shared/home-layout'
import { Badge } from '@9z/ui-shared/badge'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@9z/ui-shared/item'
import { ResponsiveColumns } from '@9z/ui-shared/responsive-columns'
import ArrowRight from 'lucide-react/icons/arrow-right'
import Puzzle from 'lucide-react/icons/puzzle'
import type { Row } from './home-arrangement.js'
import { useEditor } from './home-editor-state.js'

export const lastLink = (items: Row[], block: Row) =>
  block.kind === 'link' && items.length > 1 && items.at(-1) === block

export function BlockRead({
  block,
  editable = false,
  nested = false,
  intro = false,
}: {
  block: Row
  editable?: boolean
  nested?: boolean
  intro?: boolean
}) {
  const { catalog, nameOf } = useEditor()
  switch (block.kind) {
    case 'columns':
      return (
        <ResponsiveColumns divided widths={block.sizes}>
          {block.cols.map(col => (
            <div key={col.key} className="flex w-full min-w-0 flex-col items-start gap-3">
              {col.items.map(item => (
                <div key={item.key} className={lastLink(col.items, item) ? 'mt-auto w-full' : 'w-full'}>
                  <BlockRead block={item} nested />
                </div>
              ))}
            </div>
          ))}
        </ResponsiveColumns>
      )
    case 'heading':
      if (!editable) {
        return nested ? (
          <h3 className="m-0 text-xl/tight font-semibold tracking-tight">{block.text}</h3>
        ) : (
          <h2 className="m-0 text-[21px]/tight font-semibold tracking-tight text-balance">{block.text}</h2>
        )
      }
      if (nested) return <span className="block text-lg/7 font-semibold tracking-tight">{block.text}</span>
      return (
        <span className="block text-home-heading-sm/tight font-semibold tracking-tight text-balance @min-[34rem]/page:text-home-heading/tight">
          {block.text}
        </span>
      )
    case 'paragraph':
      if (!editable)
        return (
          <p
            className={
              intro
                ? 'mt-4 mb-0 max-w-[34em] text-base leading-[1.9] whitespace-pre-wrap text-balance text-foreground/70 @min-[35rem]/page:mt-5 @min-[35rem]/page:text-[17px]'
                : 'm-0 text-[15px]/7 whitespace-pre-wrap text-pretty text-muted-foreground'
            }
          >
            {block.text}
          </p>
        )
      return (
        <span className="block whitespace-pre-wrap font-normal text-home-copy-sm leading-[1.8] text-pretty text-muted-foreground @min-[36rem]/page:text-base">
          {block.text}
        </span>
      )
    case 'link':
      return editable ? (
        <span className={`inline-flex items-center gap-2 text-sm font-medium ${nested ? 'min-h-7' : 'min-h-9'}`}>
          {block.text}
          <ArrowRight className="size-4 shrink-0" />
        </span>
      ) : (
        <ButtonLink
          variant="ghost"
          className={`h-auto max-w-full justify-start gap-1.5 px-0 text-left whitespace-normal hover:bg-transparent has-[>svg]:px-0 ${intro ? 'mt-2' : ''} ${nested ? 'min-h-7 py-0 pointer-coarse:min-h-11' : 'min-h-11'}`}
          href={block.href}
          target="_blank"
          rel="noreferrer"
        >
          {block.text}
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </ButtonLink>
      )
    case 'image':
      return (
        <img className={`block h-auto max-w-full rounded-lg ${intro ? 'mt-5' : ''}`} src={block.src} alt={block.alt} />
      )
    case 'rsc':
      return (
        <Item variant="muted" className="box-border w-full flex-nowrap gap-3 py-5">
          <ItemMedia className="self-center! translate-y-0! rounded-lg bg-background p-2.5">
            <Puzzle className="size-5" aria-hidden="true" />
          </ItemMedia>
          <ItemContent className="min-w-0">
            <ItemTitle>{nameOf(block)}</ItemTitle>
            <ItemDescription>
              {catalog.has(contributionKey(block)) ? `由 ${block.namespace} 服务提供` : '已撤回，首页不展示'}
            </ItemDescription>
          </ItemContent>
          <Badge variant="outline" className="hidden @min-[25rem]/page:inline-flex">
            服务区块
          </Badge>
        </Item>
      )
  }
}
