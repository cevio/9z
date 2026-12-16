import { HomeSection } from '@9z/home-shared/home-content'
import type { Introduction } from '@9z/home-shared/site'
import { SiteMetadata } from '@9z/home-shared/site-metadata'
import { SiteFooter, footerLink } from '@9z/home-shared/site-footer'
import type { HomeAccount, HomeLocalBlock, HomePageData } from '@9z/home-shared'
import { homeSections } from '@9z/home-shared/home-layout'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Separator } from '@9z/ui-shared/separator'
import { SitePageHeader } from '@9z/ui-shared/site-header'
import ArrowUp from 'lucide-react/icons/arrow-up'
import { Fragment } from 'react'
import { AccountMenu } from './home-client.js'

export type HomePageInput = Pick<HomePageData, 'site' | 'links'> & { account: HomeAccount }

type HomeSlot =
  | HomePageInput
  | { blocks: HomeLocalBlock[]; first: boolean; info?: Introduction }
  | { footer: HomePageData['site']; contact: boolean }

export default function HomePage({ input }: { input: HomeSlot }) {
  if ('footer' in input)
    return (
      <footer className="mt-auto flex min-w-0 flex-col gap-4 pt-9 pb-5">
        <Separator />
        <SiteFooter
          site={input.footer}
          contact={input.contact}
          backToTop={
            <ButtonLink href="#top" variant="ghost" className={footerLink}>
              返回顶部
              <ArrowUp aria-hidden="true" className="size-3.5" />
            </ButtonLink>
          }
        />
      </footer>
    )
  if ('blocks' in input)
    return (
      <div className="flex min-w-0 flex-col gap-8 @min-[35rem]/page:gap-9">
        {homeSections(input.blocks).map((items, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Sections derive from a static snapshot.
          <Fragment key={index}>
            {index > 0 && <Separator />}
            <HomeSection items={items} info={input.info} first={input.first && index === 0} />
          </Fragment>
        ))}
      </div>
    )

  return (
    <>
      <SiteMetadata site={input.site} title={input.site.title || input.site.name} />
      <SitePageHeader
        title={input.site.name}
        links={input.links}
        currentPath="/"
        account={<AccountMenu account={input.account} />}
      />
    </>
  )
}
