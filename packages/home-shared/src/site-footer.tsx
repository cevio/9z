import type { ReactNode } from 'react'
import type { SiteInfo } from './site.js'
import { SiteContact, type ContactIcons } from './site-intro.js'
import { ButtonLink } from '@9z/ui-shared/button-link'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'

export const footerLink =
  'h-auto min-h-7 max-w-full gap-1.5 px-0 py-0 text-left text-[13px] whitespace-normal text-inherit hover:bg-transparent hover:underline underline-offset-4 has-[>svg]:px-0 pointer-coarse:min-h-10'

function Detail({ title, url, arrow, newTab }: { title: string; url: string; arrow?: ReactNode; newTab?: boolean }) {
  if (!title) return null
  return url ? (
    <ButtonLink
      href={url}
      variant="ghost"
      className={footerLink}
      target={newTab ? '_blank' : undefined}
      rel={newTab ? 'noreferrer' : undefined}
    >
      {title}
      {arrow}
    </ButtonLink>
  ) : (
    <span>{title}</span>
  )
}
export function SiteFooter({
  site: s,
  contact = true,
  icons,
  backToTop,
  newTab,
}: {
  site: SiteInfo
  contact?: boolean
  icons?: ContactIcons
  backToTop?: ReactNode
  newTab?: boolean
}) {
  const year = new Date().getFullYear()
  const ExternalIcon = icons?.external ?? ArrowUpRight
  const { copyrightStartYear: start } = s
  return (
    <div className="flex w-full min-w-0 flex-col gap-4 text-[13px] leading-5 wrap-anywhere text-muted-foreground">
      {contact && <SiteContact site={s} newTab={newTab} icons={icons} />}
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-5 gap-y-1">
        <div className="flex min-w-0 flex-col">
          {s.footer && <span className="mb-1 whitespace-pre-wrap">{s.footer}</span>}
          <div className="flex flex-wrap items-center gap-x-2.5">
            <span className="inline-flex min-h-7 max-w-full flex-wrap items-center gap-x-1">
              © {start && Number(start) < year ? `${start}–` : ''}
              {year}
              <Detail title={s.copyrightOwner || s.name} url={s.copyrightUrl} newTab={newTab} />
            </span>
            {s.copyrightNotice && <span>{s.copyrightNotice}</span>}
            {s.licenseName && (
              <span className="inline-flex max-w-full items-center gap-2.5">
                <span aria-hidden className="text-foreground/30">
                  ·
                </span>
                <Detail
                  title={s.licenseName}
                  url={s.licenseUrl}
                  arrow={<ExternalIcon aria-hidden className="size-3" />}
                  newTab={newTab}
                />
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 empty:hidden">
            <Detail title={s.icpNumber} url={s.icpUrl} newTab={newTab} />
            <Detail title={s.publicSecurityNumber} url={s.publicSecurityUrl} newTab={newTab} />
            {s.privacyUrl && <Detail title="隐私政策" url={s.privacyUrl} newTab={newTab} />}
            {s.termsUrl && <Detail title="使用条款" url={s.termsUrl} newTab={newTab} />}
            {s.footerLinks.map((link, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Public links do not have unique IDs.
              <Detail key={index} {...link} newTab={newTab} />
            ))}
          </div>
        </div>
        {(backToTop || s.establishedAt) && (
          <div className="flex flex-col items-end @max-[31rem]/page:mt-1 @max-[31rem]/page:w-full @max-[31rem]/page:flex-row-reverse @max-[31rem]/page:items-center @max-[31rem]/page:justify-between">
            {backToTop}
            {s.establishedAt && <span className="leading-7">始于 {s.establishedAt.replaceAll('-', '.')}</span>}
          </div>
        )}
      </div>
    </div>
  )
}
