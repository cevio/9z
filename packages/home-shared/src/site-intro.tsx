import { ButtonLink } from '@9z/ui-shared/button-link'
import { SiteIntro } from '@9z/ui-shared/site-intro'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import Mail from 'lucide-react/icons/mail'
import type { ComponentType } from 'react'
import type { Introduction } from './site.js'

export type ContactIcons = {
  mail: ComponentType<{ className: string }>
  external: ComponentType<{ className: string }>
}

const contactLink =
  'h-auto min-h-7 max-w-full px-0 py-0 text-left whitespace-normal hover:bg-transparent hover:underline underline-offset-4 has-[>svg]:px-0 pointer-coarse:min-h-10'
export function SiteContact({
  site: { contactEmail, socialLinks },
  newTab,
  icons,
}: {
  site: Introduction
  newTab?: boolean
  icons?: ContactIcons
}) {
  if (!contactEmail && !socialLinks.length) return null
  const MailIcon = icons?.mail ?? Mail
  const ExternalIcon = icons?.external ?? ArrowUpRight
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1 text-sm text-foreground/85 @max-[21rem]/page:flex-col @max-[21rem]/page:items-start">
      {contactEmail && (
        <ButtonLink variant="ghost" className={contactLink} href={`mailto:${contactEmail}`}>
          <MailIcon aria-hidden className="size-4 text-muted-foreground" />
          {contactEmail}
        </ButtonLink>
      )}
      {socialLinks.length > 0 && (
        <div className="flex min-w-0 flex-wrap gap-x-5">
          {socialLinks.map(({ title, url }, index) => (
            <ButtonLink
              variant="ghost"
              // biome-ignore lint/suspicious/noArrayIndexKey: Public links do not have unique IDs.
              key={index}
              href={url}
              target={newTab ? '_blank' : undefined}
              rel={newTab ? 'noreferrer' : undefined}
              className={`${contactLink} gap-1`}
            >
              {title}
              <ExternalIcon className="size-3.5 text-muted-foreground" aria-hidden />
            </ButtonLink>
          ))}
        </div>
      )}
    </div>
  )
}

export function SiteIntroduction({ site, first, newTab }: { site: Introduction; first: boolean; newTab?: boolean }) {
  const { slogan, description } = site
  const copy = description && (
    <p
      className={`m-0 max-w-[34em] whitespace-pre-wrap text-pretty text-foreground/70 ${first ? 'text-base leading-[1.9] @min-[35rem]/page:text-[17px]' : 'text-[15px]/7'} ${slogan ? 'mt-4' : ''}`}
    >
      {description}
    </p>
  )
  return (
    <section aria-label="站点介绍" className="flex w-full min-w-0 flex-col gap-4">
      {slogan && first ? (
        <SiteIntro title={slogan}>{copy}</SiteIntro>
      ) : slogan ? (
        <div>
          <h2 className="m-0 text-[21px]/tight font-semibold tracking-tight text-balance">{slogan}</h2>
          {copy}
        </div>
      ) : (
        copy
      )}
      <SiteContact site={site} newTab={newTab} />
    </section>
  )
}
