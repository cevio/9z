import { ButtonLink } from '@9z/ui-shared/button-link'
import { Empty, EmptyDescription } from '@9z/ui-shared/empty'
import { Item, ItemContent, ItemDescription, ItemGroup } from '@9z/ui-shared/item'
import { Separator } from '@9z/ui-shared/separator'
import ArrowRight from 'lucide-react/icons/arrow-right'
import type { HomeListPreview } from './home-layout.js'

const date = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Asia/Shanghai',
})

const postLink =
  'group flex h-auto w-full min-w-0 flex-nowrap rounded-sm px-0 text-left whitespace-normal hover:bg-transparent!'
const leadLink = `${postLink} flex-col items-start pt-2 pb-6 @min-[46rem]/page:py-3`
const rowLink = `${postLink} min-h-13 grow justify-between gap-4`
const arrow = 'size-3.5 transition-transform motion-safe:group-hover:translate-x-0.5'

function PublishedAt({ value, compact }: { value: string; compact?: boolean }) {
  const [year, month, day] = date.format(new Date(value)).split('/')
  return (
    <time
      className="shrink-0 font-mono text-xs font-normal text-muted-foreground tabular-nums"
      dateTime={value}
      title={`${year}.${month}.${day}`}
    >
      <span className={compact ? 'hidden @min-[35rem]/page:inline' : undefined}>{year}.</span>
      {month}.{day}
    </time>
  )
}

export function HomeHeading({
  title,
  more,
  newTab,
}: {
  title: string
  more?: HomeListPreview['more']
  newTab?: boolean
}) {
  const links = newTab ? { target: '_blank', rel: 'noreferrer' } : undefined
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="m-0 text-[21px]/tight font-semibold tracking-tight">{title}</h2>
      {more && (
        <ButtonLink
          href={more.href}
          {...links}
          variant="ghost"
          className="group min-h-11 gap-1.5 px-0 text-muted-foreground hover:bg-transparent hover:text-foreground has-[>svg]:px-0"
        >
          {more.title}
          <ArrowRight aria-hidden className={arrow} />
        </ButtonLink>
      )}
    </div>
  )
}

export function HomeList({ title, data, newTab }: { title: string; data: HomeListPreview; newTab?: boolean }) {
  const links = newTab ? { target: '_blank', rel: 'noreferrer' } : undefined
  const {
    items: [latest, ...others],
    more,
    empty,
  } = data
  return (
    <section aria-label={title} className="w-full min-w-0">
      <HomeHeading title={title} more={more} newTab={newTab} />
      {latest ? (
        <ItemGroup
          aria-label={`${title}列表`}
          className={
            others.length
              ? '@min-[46rem]/page:grid @min-[46rem]/page:grid-cols-[41%_minmax(0,1fr)] @min-[46rem]/page:gap-x-10'
              : undefined
          }
        >
          <li
            className="relative flex min-w-0 @min-[46rem]/page:not-only:pr-9"
            style={others.length ? { gridRow: `span ${others.length}` } : undefined}
          >
            <Item asChild className="group border-0 p-0">
              <ButtonLink
                href={latest.href}
                {...links}
                aria-label={latest.title}
                title={latest.title}
                variant="ghost"
                className={`${leadLink} ${latest.summary ? 'gap-3' : 'gap-4 @min-[46rem]/page:gap-5'}`}
              >
                <span className="flex flex-wrap items-center gap-2.5 text-xs">
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden className="size-1.5 rounded-full bg-site-current" />
                    最新发布
                  </span>
                  <span aria-hidden className="text-foreground/40">
                    ·
                  </span>
                  <PublishedAt value={latest.publishedAt} />
                </span>
                <span className="line-clamp-3 max-w-full text-[24px]/[1.4] font-semibold tracking-[-0.035em] wrap-anywhere text-balance @min-[35rem]/page:text-[29px]/[1.4]">
                  {latest.title}
                </span>
                {latest.summary && (
                  <ItemDescription className="m-0 line-clamp-5 w-full text-sm/6 wrap-anywhere text-wrap">
                    {latest.summary}
                  </ItemDescription>
                )}
                <span className="inline-flex items-center gap-1.5 text-[13px]">
                  阅读全文
                  <ArrowRight aria-hidden className={arrow} />
                </span>
              </ButtonLink>
            </Item>
            {others.length > 0 && (
              <Separator orientation="vertical" className="absolute top-0 right-0 hidden @min-[46rem]/page:block" />
            )}
          </li>
          {others.map((post, index) => (
            <li key={post.href} className="flex min-w-0 flex-col">
              <Separator className={index === 0 ? '@min-[46rem]/page:hidden' : undefined} />
              <Item asChild className="group border-0 p-0">
                <ButtonLink
                  href={post.href}
                  {...links}
                  aria-label={post.title}
                  variant="ghost"
                  className={post.summary ? `${rowLink} items-start py-3 [&_time]:mt-1` : rowLink}
                >
                  <ItemContent className="min-w-0 gap-[3px]">
                    <span className="text-[15px]/6 wrap-anywhere text-pretty underline-offset-4 group-hover:underline">
                      {post.title}
                    </span>
                    {post.summary && (
                      <ItemDescription className="m-0 line-clamp-1 text-[13px]/5 wrap-anywhere text-wrap">
                        {post.summary}
                      </ItemDescription>
                    )}
                  </ItemContent>
                  <PublishedAt value={post.publishedAt} compact />
                </ButtonLink>
              </Item>
            </li>
          ))}
        </ItemGroup>
      ) : (
        <Empty>
          <EmptyDescription>{empty}</EmptyDescription>
        </Empty>
      )}
    </section>
  )
}
