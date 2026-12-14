import type { HomeContent, HomePageData } from '@9z/home-shared'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Separator } from '@9z/ui-shared/separator'
import ArrowRight from 'lucide-react/icons/arrow-right'
import ArrowUp from 'lucide-react/icons/arrow-up'
import { HomeNavigation } from './home-navigation.js'

export type HomePageInput = Pick<HomePageData, 'title' | 'links'>

type HomeSlot = HomePageInput | { blocks: HomeContent[] } | { footer: string }

function Content({ block }: { block: HomeContent }) {
  switch (block.kind) {
    case 'heading':
      return (
        <h2 className="m-0 text-home-heading-sm/tight font-semibold tracking-tight text-balance not-first:mt-7 sm:text-home-heading/tight lg:not-first:mt-9">
          {block.text}
        </h2>
      )
    case 'paragraph':
      return (
        <p className="m-0 text-home-copy-sm leading-[1.8] whitespace-pre-wrap text-pretty text-muted-foreground md:text-base">
          {block.text}
        </p>
      )
    case 'image':
      return <img src={block.src} alt={block.alt} className="block h-auto max-w-full rounded-lg" />
    case 'link':
      return (
        <ButtonLink
          variant="ghost"
          className="-ml-2.5 box-border h-auto min-h-11 max-w-full justify-start text-left whitespace-normal"
          href={block.href}
        >
          {block.text}
          <ArrowRight aria-hidden="true" data-icon="inline-end" />
        </ButtonLink>
      )
  }
}

export default function HomePage({ input }: { input: HomeSlot }) {
  if ('footer' in input)
    return (
      <footer className="mt-14 pb-5 sm:mt-20">
        <Separator />
        <div className="flex items-center justify-between gap-4 py-5">
          <span className="text-sm whitespace-pre-wrap text-muted-foreground">{input.footer}</span>
          <ButtonLink href="#top" variant="ghost" className="-mr-2.5 box-border min-h-11">
            返回顶部
            <ArrowUp aria-hidden="true" data-icon="inline-end" />
          </ButtonLink>
        </div>
      </footer>
    )
  if ('blocks' in input)
    return (
      <div className="flex min-w-0 flex-col items-start gap-3 sm:gap-5">
        {input.blocks.map((block, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Local Flight slots contain only stateless server-rendered content.
          <Content key={index} block={block} />
        ))}
      </div>
    )

  const [name, ...suffix] = input.title.split('.')
  return (
    <header
      id="top"
      className="@container/nav flex min-h-[4.75rem] items-center justify-between gap-5 sm:min-h-[5.75rem]"
    >
      <a
        href="#main"
        className="sr-only text-inherit focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-background focus:p-3"
      >
        跳到正文
      </a>
      <h1 className="m-0 min-w-0 text-site-name/none font-bold tracking-[-0.055em]">
        <a
          href="/"
          className="flex min-h-11 items-center rounded-lg text-inherit no-underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span>
            {name}
            <span className="text-site-mark empty:after:content-['.']">{suffix.length ? '.' : null}</span>
            {suffix.join('.')}
          </span>
        </a>
      </h1>
      <nav id="home-navigation" aria-label="站点导航" className="-mr-2 min-w-11 @[41rem]/nav:mr-0">
        <HomeNavigation links={input.links} />
      </nav>
    </header>
  )
}
