import type { HomeLocalBlock } from './home-layout.js'
import type { Introduction } from './site.js'
import { SiteIntroduction } from './site-intro.js'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { ResponsiveColumns } from '@9z/ui-shared/responsive-columns'
import { SiteIntro, SiteIntroTitle } from '@9z/ui-shared/site-intro'
import ArrowRight from 'lucide-react/icons/arrow-right'

const textLink =
  'group h-auto max-w-full justify-start gap-1.5 px-0 text-left whitespace-normal hover:bg-transparent has-[>svg]:px-0'

export function HomeContentView({
  inline = false,
  newTab,
  block,
  nested = false,
  intro = false,
}: {
  newTab?: boolean
  inline?: boolean
  block: HomeLocalBlock
  nested?: boolean
  intro?: boolean
}) {
  const Heading = inline ? 'span' : nested ? 'h3' : 'h2'
  const Paragraph = inline ? 'span' : 'p'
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
                  <HomeContentView block={item} nested newTab={newTab} />
                </div>
              ))}
            </div>
          ))}
        </ResponsiveColumns>
      )
    case 'heading':
      if (intro) return <SiteIntroTitle title={block.text} inline={inline} />
      return (
        <Heading
          className={`m-0 font-semibold tracking-tight ${nested ? 'text-xl/tight' : 'text-[21px]/tight text-balance'}`}
        >
          {block.text}
        </Heading>
      )
    case 'paragraph':
      return (
        <Paragraph
          className={
            intro
              ? `mb-0 max-w-[34em] text-base font-normal leading-[1.9] whitespace-pre-wrap text-pretty text-foreground/70 @min-[35rem]/page:text-[17px] ${inline ? '' : 'mt-4 @min-[35rem]/page:mt-5'}`
              : 'm-0 text-[15px]/7 whitespace-pre-wrap font-normal text-pretty text-muted-foreground'
          }
        >
          {block.text}
        </Paragraph>
      )
    case 'image':
      return (
        <img
          src={block.src}
          alt={block.alt}
          className={`block h-auto max-w-full rounded-lg ${intro && !inline ? 'mt-5' : ''}`}
        />
      )
    case 'link':
      if (inline)
        return (
          <span className={`inline-flex items-center gap-1.5 text-sm font-medium ${nested ? 'min-h-7' : 'min-h-9'}`}>
            {block.text}
            <ArrowRight aria-hidden className="size-3.5 shrink-0" />
          </span>
        )
      return (
        <ButtonLink
          variant="ghost"
          className={`${textLink} ${nested ? 'min-h-7 py-0 pointer-coarse:min-h-11' : 'min-h-11'} ${intro ? 'mt-2' : ''}`}
          href={block.href}
          target={newTab ? '_blank' : undefined}
          rel={newTab ? 'noreferrer' : undefined}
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

export function HomeSection({
  items,
  first,
  info,
  newTab,
}: {
  items: HomeLocalBlock[]
  first: boolean
  info?: Introduction
  newTab?: boolean
}) {
  const [head] = items
  if (head.kind === 'site-intro') return info && <SiteIntroduction site={info} first={first} newTab={newTab} />
  const intro = first && head.kind === 'heading'
  const content = items.slice(intro ? 1 : 0).map((block, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: Published blocks have no persistent IDs.
    <HomeContentView key={index} block={block} newTab={newTab} intro={intro} />
  ))
  if (intro) return <SiteIntro title={head.text}>{content}</SiteIntro>
  return <div className="flex min-w-0 flex-col items-start gap-3">{content}</div>
}
