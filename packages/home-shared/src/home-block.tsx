import { Badge } from '@9z/ui-shared/badge'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Empty, EmptyDescription } from '@9z/ui-shared/empty'
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@9z/ui-shared/item'
import ChevronRight from 'lucide-react/icons/chevron-right'
import type { HomeBlockContent, HomePreview } from './home-layout.js'
import { HomeHeading, HomeList } from './home-list.js'

const tab = { target: '_blank', rel: 'noreferrer' }

function grid(count: number) {
  const base = 'm-0 grid min-w-0 list-none gap-3 p-0'
  if (count === 1) return base
  const columns = `${base} @min-[30rem]/page:grid-cols-2`
  return count === 2 ? columns : `${columns} @min-[46rem]/page:grid-cols-3`
}

function Gallery({ title, data }: { title: string; data: Extract<HomePreview, { kind: 'gallery' }> }) {
  return (
    <ItemGroup className={grid(data.items.length)}>
      {data.items.map(({ src }, index) => (
        <li key={src} className="min-w-0">
          {data.format === 'image' ? (
            <ButtonLink
              href={src}
              {...tab}
              variant="ghost"
              className={`block h-auto w-full overflow-hidden rounded-lg bg-muted p-0 ${data.items.length === 1 ? 'aspect-video' : 'aspect-[3/2]'}`}
            >
              <img
                src={src}
                alt={`${title} ${index + 1}`}
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            </ButtonLink>
          ) : (
            <video
              src={src}
              aria-label={`${title} ${index + 1}`}
              preload="none"
              controls
              playsInline
              muted
              className="aspect-video w-full rounded-lg bg-black"
            />
          )}
        </li>
      ))}
    </ItemGroup>
  )
}

function Groups({ data, preview }: { data: Extract<HomePreview, { kind: 'groups' }>; preview?: boolean }) {
  return (
    <div className="grid gap-6">
      {data.items.map(group => (
        <div className="grid min-w-0 gap-2" key={group.href}>
          <h3 className="m-0 min-w-0">
            <ButtonLink
              href={group.href}
              {...(preview && tab)}
              variant="link"
              className="h-auto min-h-9 max-w-full justify-start gap-1 px-0 text-base whitespace-normal has-[>svg]:px-0"
            >
              {group.title}
              <ChevronRight aria-hidden />
            </ButtonLink>
          </h3>
          <ItemGroup className={grid(group.items.length)}>
            {group.items.map(card => (
              <li key={card.id} className="min-w-0">
                <Item asChild variant="outline" size="sm" className="h-full flex-nowrap items-start p-3">
                  <a href={card.href} {...tab} className="text-inherit no-underline">
                    {card.cover && (
                      <img
                        className="aspect-[2/3] w-16 shrink-0 rounded-md bg-muted object-cover"
                        src={card.cover}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    )}
                    <ItemContent className="min-w-0">
                      <ItemTitle className="flex-wrap wrap-anywhere">
                        {card.title}
                        {card.badge && (
                          <Badge variant="secondary" className="max-w-full truncate">
                            {card.badge}
                          </Badge>
                        )}
                      </ItemTitle>
                      {card.description && (
                        <ItemDescription className="m-0 line-clamp-2 text-[13px]/5 wrap-anywhere">
                          {card.description}
                        </ItemDescription>
                      )}
                    </ItemContent>
                  </a>
                </Item>
              </li>
            ))}
          </ItemGroup>
        </div>
      ))}
    </div>
  )
}

export function HomeBlockView({ title, data, preview }: HomeBlockContent & { preview?: boolean }) {
  if (data.kind === 'list') return <HomeList title={title} data={data} newTab={preview} />
  if (!data.items.length && !preview) return null
  return (
    <section aria-label={title} className="w-full min-w-0">
      <HomeHeading title={title} more={data.kind === 'groups' ? data.more : undefined} newTab={preview} />
      {!data.items.length ? (
        <Empty>
          <EmptyDescription>暂无可展示的内容，首页将隐藏此区块。</EmptyDescription>
        </Empty>
      ) : data.kind === 'gallery' ? (
        <Gallery title={title} data={data} />
      ) : (
        <Groups data={data} preview={preview} />
      )}
    </section>
  )
}

export default function HomeBlock({ input }: { input: HomeBlockContent | null }) {
  return input && <HomeBlockView {...input} />
}
