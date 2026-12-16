import { ButtonLink } from '@9z/ui-shared/button-link'
import { Empty, EmptyDescription } from '@9z/ui-shared/empty'
import { Pagination, PaginationContent, PaginationItem, PaginationLink } from '@9z/ui-shared/pagination'
import { Separator } from '@9z/ui-shared/separator'
import ArrowRight from 'lucide-react/icons/arrow-right'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import ChevronLeft from 'lucide-react/icons/chevron-left'
import ChevronRight from 'lucide-react/icons/chevron-right'
import type { Archives, LinesData } from '../protocol/views.js'
import { blogHome, blogPath, postPath, destination } from '../protocol/routes.js'
import { ArchiveFilter } from './archive-filter.js'

type List = Extract<LinesData['main'], { kind: 'list' }>
type Summary = List['items'][number]
export const link = 'transition-colors hover:text-foreground hover:underline underline-offset-4 decoration-1'
export const muted = 'text-[13px] leading-5 text-muted-foreground'

export function PageHeading({ title, note, count }: { title: string; note?: string | null; count?: string }) {
  return (
    <header className="mb-7 flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-[30px]/tight font-bold tracking-tight sm:text-[34px]">{title}</h1>
        {count && <span className={muted}>{count}</span>}
      </div>
      {note && <p className="text-[15px]/7 text-muted-foreground">{note}</p>}
    </header>
  )
}

export function Tags({ tags }: { tags: Summary['tags'] }) {
  return (
    <div className={`${muted} flex flex-wrap gap-x-4 gap-y-2.5`}>
      {tags.map(tag => (
        <a key={tag.id} href={blogPath(`tags/${tag.slug}`)} className={link}>
          <span className="mr-0.5 text-muted-foreground/75">#</span>
          {tag.name}
        </a>
      ))}
    </div>
  )
}

export function BlogDate({ date, className }: { date: Date; className?: string }) {
  const dateLabel = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, '0'))
    .join('.')
  return (
    <time className={className} dateTime={date.toISOString()}>
      {dateLabel}
    </time>
  )
}

function Category({ post }: { post: Summary }) {
  return (
    <a className={link} href={blogPath(`categories/${post.category.slug}`)}>
      {post.category.name}
    </a>
  )
}

export function PostMeta({ post, lead = false }: { post: Summary; lead?: boolean }) {
  return (
    <div className={`${muted} flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums`}>
      {lead && (
        <>
          <span className="inline-flex items-center gap-2 font-medium text-foreground">
            <span aria-hidden className="size-1.5 rounded-full bg-site-mark" />
            最新发布
          </span>
          <span aria-hidden>·</span>
        </>
      )}
      <Category post={post} />
      <span aria-hidden>·</span>
      <BlogDate date={post.publishedAt} />
    </div>
  )
}

function Lead({ post }: { post: Summary }) {
  const href = postPath(post)
  return (
    <article className="flex min-w-0 flex-col items-start gap-4 pb-8 sm:gap-5 sm:pb-10">
      <PostMeta post={post} lead />
      <h1 className="text-[30px]/[1.32] font-bold tracking-[-0.045em] text-balance sm:text-[38px] lg:text-[42px]">
        <a href={href} className={link}>
          {post.title}
        </a>
        {!/[。！？.!?]$/u.test(post.title) && (
          <span aria-hidden className="text-site-mark">
            。
          </span>
        )}
      </h1>
      {post.summary && (
        <p className="max-w-[36em] text-[16px]/[1.9] text-foreground/75 sm:text-[17px]">{post.summary}</p>
      )}
      <ButtonLink href={href} variant="link" size="sm" className="has-[>svg]:px-0">
        阅读全文
        <ArrowRight data-icon="inline-end" />
      </ButtonLink>
    </article>
  )
}

function PostRow({ post }: { post: Summary }) {
  return (
    <article className="flex min-w-0 flex-col gap-2.5 border-t py-7">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[21px]/snug font-semibold tracking-tight sm:text-[23px]">
          <a href={postPath(post)} className={link}>
            {post.title}
          </a>
        </h2>
        <BlogDate date={post.publishedAt} className={`${muted} hidden shrink-0 tabular-nums sm:block`} />
      </div>
      {post.summary && <p className="line-clamp-2 text-[15px]/[1.85] text-foreground/70">{post.summary}</p>}
      <div className={`${muted} flex flex-wrap items-center gap-3`}>
        <Category post={post} />
        <BlogDate date={post.publishedAt} className="sm:hidden" />
        {post.tags.length > 0 && (
          <div className="hidden sm:contents">
            <span aria-hidden>·</span>
            <Tags tags={post.tags.slice(0, 2)} />
          </div>
        )}
      </div>
    </article>
  )
}

function CategoryStrip({ list, categories }: { list: List; categories: LinesData['categories'] }) {
  const current = list.section === 'categories' ? list.term.id : null
  return (
    <nav
      aria-label="分类筛选"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t py-3 text-[13px] min-[385px]:gap-x-5 min-[385px]:text-sm lg:hidden"
    >
      {[{ id: null, name: '全部', slug: '' }, ...categories].map(category => (
        <a
          key={category.id ?? 'all'}
          className="py-1 text-muted-foreground hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
          href={category.id ? blogPath(`categories/${category.slug}`) : blogPath()}
          aria-current={current === category.id ? 'page' : undefined}
        >
          {category.name}
        </a>
      ))}
    </nav>
  )
}

function ArchiveRows({ items }: Pick<Archives, 'items'>) {
  const groups = new Map<string, Summary[]>()
  for (const post of items) {
    const month = post.publishedAt.toISOString().slice(0, 7)
    if (!groups.has(month)) groups.set(month, [])
    groups.get(month)?.push(post)
  }
  return (
    <div className="flex flex-col gap-9">
      {Array.from(groups, ([key, posts]) => {
        const [year, month] = key.split('-').map(Number)
        return (
          <section key={key}>
            <h2 className="mb-2 flex items-center gap-3 text-sm font-medium text-muted-foreground tabular-nums">
              <a className={link} href={archiveHref(year, month)}>
                {year} 年 {month} 月
              </a>
              <Separator className="flex-1" />
            </h2>
            {posts.map(post => (
              <article
                key={post.id}
                className="group grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-baseline gap-x-2 gap-y-0.5 py-3.5 sm:grid-cols-[4rem_minmax(0,1fr)_6rem_1.5rem]"
              >
                <time className={`${muted} tabular-nums`} dateTime={post.publishedAt.toISOString()}>
                  {post.publishedAt.toISOString().slice(8, 10)} 日
                </time>
                <h3 className="min-w-0 text-[16px]/[1.6] font-medium tracking-tight sm:text-[18px]">
                  <a className={link} href={postPath(post)}>
                    {post.title}
                  </a>
                </h3>
                <span className={`${muted} col-start-2 sm:col-auto sm:justify-self-end`}>
                  <Category post={post} />
                </span>
                <a
                  href={postPath(post)}
                  aria-label={`阅读${post.title}`}
                  className="col-start-3 row-start-1 self-center justify-self-end text-muted-foreground group-hover:text-foreground sm:col-start-4"
                >
                  <ArrowUpRight className="size-4" />
                </a>
              </article>
            ))}
          </section>
        )
      })}
    </div>
  )
}

export function archiveHref(year: number, month?: number) {
  return destination(blogPath('archives'), { year: String(year), month: month ? String(month) : undefined })
}

function Pager({ list, path }: { list: List | Archives; path: string }) {
  const { page, total, limit } = list
  const end = Math.min(10000, Math.ceil(total / limit))
  if (page === 1 && end <= 1) return null
  const first = Math.max(1, Math.min(page - 2, end - 4))
  const pages = Array.from({ length: Math.min(5, end) }, (_, i) => first + i)
  function href(value: number) {
    const query = new URLSearchParams()
    if (list.kind === 'archives')
      for (const [key, field] of Object.entries(list.selection)) query.set(key, String(field))
    if (value > 1) query.set('page', String(value))
    return query.size ? `${path}?${query}` : path
  }
  return (
    <Pagination className="mt-8">
      <PaginationContent>
        {page > 1 && (
          <PaginationItem>
            <PaginationLink aria-label="上一页" size="sm" rel="prev" href={href(page - 1)}>
              <ChevronLeft />
              <span className="hidden sm:inline">上一页</span>
            </PaginationLink>
          </PaginationItem>
        )}
        {pages.map(n => (
          <PaginationItem key={n}>
            <PaginationLink
              aria-label={`第 ${n} 页`}
              isActive={n === page}
              href={href(n)}
              className="max-sm:size-8 max-sm:text-xs"
            >
              {n}
            </PaginationLink>
          </PaginationItem>
        ))}
        {page < end && (
          <PaginationItem>
            <PaginationLink aria-label="下一页" size="sm" rel="next" href={href(page + 1)}>
              <span className="hidden sm:inline">下一页</span>
              <ChevronRight />
            </PaginationLink>
          </PaginationItem>
        )}
      </PaginationContent>
    </Pagination>
  )
}

export function PostList({
  list,
  path,
  categories,
}: {
  list: List | Archives
  path: string
  categories: LinesData['categories']
}) {
  const home = list.kind === 'list' && list.section === blogHome
  const lead = home && list.page === 1 ? list.items[0] : undefined
  const canReset = list.kind === 'archives' ? Object.keys(list.selection).length > 0 : !home || list.page > 1
  const term = list.kind === 'list' ? list.term : null
  const note = term && ('description' in term ? term.description : `收录带有「${term.name}」标签的文章。`)
  return (
    <>
      {lead ? (
        <Lead post={lead} />
      ) : (
        <PageHeading title={home ? '全部文章' : list.title} count={`共 ${list.total} 篇`} note={note} />
      )}
      {list.kind === 'archives' ? (
        <>
          <ArchiveFilter
            key={JSON.stringify(list.selection)}
            path={path}
            selection={list.selection}
            years={list.years}
          />
          <ArchiveRows items={list.items} />
        </>
      ) : (
        <>
          <CategoryStrip list={list} categories={categories} />
          {list.items.slice(lead ? 1 : 0).map(post => (
            <PostRow key={post.id} post={post} />
          ))}
          {list.items.length > 0 && <Separator />}
        </>
      )}
      {!list.items.length && (
        <Empty>
          <EmptyDescription>{list.kind === 'archives' ? '这段时间没有文章' : '这里还没有文章。'}</EmptyDescription>
          {canReset && (
            <ButtonLink variant="outline" size="sm" href={list.kind === 'archives' ? path : blogPath()}>
              {list.kind === 'archives' ? '查看全部归档' : '返回博客首页'}
            </ButtonLink>
          )}
        </Empty>
      )}
      <Pager list={list} path={path} />
    </>
  )
}
