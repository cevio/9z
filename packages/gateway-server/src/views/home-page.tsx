import type { HomeAccount, HomeLocalBlock, HomePageData } from '@9z/home-shared'
import { AccountMenu } from '@9z/home-shared/account-menu'
import { homeSections } from '@9z/home-shared/home-layout'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { ResponsiveColumns } from '@9z/ui-shared/responsive-columns'
import { Separator } from '@9z/ui-shared/separator'
import { SitePageHeader } from '@9z/ui-shared/site-header'
import { SiteIntro } from '@9z/ui-shared/site-intro'
import ArrowRight from 'lucide-react/icons/arrow-right'
import ArrowUp from 'lucide-react/icons/arrow-up'
import { Fragment } from 'react'

export type HomePageInput = Pick<HomePageData, 'title' | 'links'> & { account: HomeAccount }

type HomeSlot = HomePageInput | { blocks: HomeLocalBlock[]; first: boolean } | { footer: string }

const textLink =
  'group h-auto max-w-full justify-start gap-1.5 px-0 text-left whitespace-normal hover:bg-transparent has-[>svg]:px-0'

function Content({
  block,
  nested = false,
  intro = false,
}: {
  block: HomeLocalBlock
  nested?: boolean
  intro?: boolean
}) {
  switch (block.kind) {
    case 'columns':
      return (
        <ResponsiveColumns divided widths={block.columns.map(col => col.width)}>
          {block.columns.map(({ blocks }, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: Published columns have no persistent IDs.
            <div key={index} className="flex w-full min-w-0 flex-col items-start gap-3">
              {blocks.map((item, position) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: Published blocks have no persistent IDs.
                  key={position}
                  className={
                    item.kind === 'link' && position > 0 && position === blocks.length - 1 ? 'mt-auto w-full' : 'w-full'
                  }
                >
                  <Content block={item} nested />
                </div>
              ))}
            </div>
          ))}
        </ResponsiveColumns>
      )
    case 'heading':
      if (nested) return <h3 className="m-0 text-xl/tight font-semibold tracking-tight">{block.text}</h3>
      return <h2 className="m-0 text-[21px]/tight font-semibold tracking-tight text-balance">{block.text}</h2>
    case 'paragraph':
      return (
        <p
          className={
            intro
              ? 'mt-4 mb-0 max-w-[34em] text-base leading-[1.9] whitespace-pre-wrap text-balance text-foreground/70 sm:mt-5 sm:text-[17px]'
              : 'm-0 text-[15px]/7 whitespace-pre-wrap text-pretty text-muted-foreground'
          }
        >
          {block.text}
        </p>
      )
    case 'image':
      return (
        <img src={block.src} alt={block.alt} className={`block h-auto max-w-full rounded-lg ${intro ? 'mt-5' : ''}`} />
      )
    case 'link':
      return (
        <ButtonLink
          variant="ghost"
          className={`${textLink} ${nested ? 'min-h-7 py-0 pointer-coarse:min-h-11' : 'min-h-11'} ${intro ? 'mt-2' : ''}`}
          href={block.href}
        >
          {block.text}
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
          />
        </ButtonLink>
      )
  }
}

function Section({ items, first }: { items: HomeLocalBlock[]; first: boolean }) {
  const [head] = items
  const intro = first && head.kind === 'heading'
  const content = items.slice(intro ? 1 : 0).map((block, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: Published blocks have no persistent IDs.
    <Content key={index} block={block} intro={intro} />
  ))
  if (intro) return <SiteIntro title={head.text}>{content}</SiteIntro>
  return <div className="flex min-w-0 flex-col items-start gap-3">{content}</div>
}

export default function HomePage({ input }: { input: HomeSlot }) {
  if ('footer' in input)
    return (
      <footer className="mt-auto flex min-w-0 flex-col pt-9">
        <Separator />
        <div className="flex items-center justify-between gap-3 py-4 text-[13px] text-muted-foreground">
          <span className="whitespace-pre-wrap">{input.footer}</span>
          <ButtonLink href="#top" variant="ghost" className={`${textLink} min-h-11 text-[13px]`}>
            返回顶部
            <ArrowUp aria-hidden="true" className="size-3.5" />
          </ButtonLink>
        </div>
      </footer>
    )
  if ('blocks' in input)
    return (
      <div className="flex min-w-0 flex-col gap-7 sm:gap-9">
        {homeSections(input.blocks).map((items, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Sections derive from a static snapshot.
          <Fragment key={index}>
            {index > 0 && <Separator />}
            <Section items={items} first={input.first && index === 0} />
          </Fragment>
        ))}
      </div>
    )

  return (
    <SitePageHeader
      title={input.title}
      links={input.links}
      currentPath="/"
      account={<AccountMenu account={input.account} />}
    />
  )
}
