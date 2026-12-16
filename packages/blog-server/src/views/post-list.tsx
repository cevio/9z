import { ButtonLink } from '@9z/ui-shared/button-link'
import { Empty, EmptyDescription } from '@9z/ui-shared/empty'
import { Pagination, PaginationContent, PaginationItem, PaginationLink } from '@9z/ui-shared/pagination'
import type { Archives } from '../protocol/views.js'
import type { LinesData } from '../protocol/views.js'
import { blogHome, blogPath, postPath } from '../protocol/routes.js'
import { ArchiveFilter } from './archive-filter.js'

type List = Extract<LinesData['main'], { kind: 'list' }>
type Summary = List['items'][number]
export const columns = 'grid items-start gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]'
export const section = 'flex min-w-0 flex-col gap-3 text-sm/relaxed [&_h2]:m-0 [&_h2]:text-base'

export function PostMeta({ post }: { post: Summary }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <a href={blogPath(`categories/${post.category.slug}`)}>{post.category.name}</a>
      <span aria-hidden>·</span>
      <time dateTime={post.publishedAt.toISOString()}>{post.publishedAt.toLocaleDateString('zh-CN')}</time>
    </div>
  )
}

function PostRow({ post, featured }: { post: Summary; featured: boolean }) {
  const href = postPath(post)
  if (featured)
    return (
      <article
        className={`relative isolate mb-2 flex min-h-60 flex-col justify-end gap-3 overflow-hidden rounded-xl p-6 sm:min-h-72 sm:p-10 ${
          post.coverUrl ? 'bg-black text-white' : 'lines-fold bg-muted'
        }`}
      >
        {post.coverUrl && (
          <>
            <img className="absolute inset-0 -z-20 size-full object-cover" src={post.coverUrl} alt="" />
            <span className="absolute inset-0 -z-10 bg-linear-to-t from-black/90 to-black/25" />
          </>
        )}
        <PostMeta post={post} />
        <h2 className="m-0 text-2xl/snug tracking-tight text-balance sm:text-4xl/snug">
          <a href={href}>{post.title}</a>
        </h2>
        {post.summary && <p className="m-0 line-clamp-2 max-w-2xl text-base/relaxed">{post.summary}</p>}
      </article>
    )
  return (
    <article className="flex items-center gap-5 border-0 border-b border-solid border-border py-6">
      <div className="flex min-w-0 grow flex-col gap-2">
        <h2 className="m-0 text-xl/snug tracking-tight md:text-2xl/snug">
          <a href={href}>{post.title}</a>
        </h2>
        {post.summary && <p className="m-0 line-clamp-2 leading-relaxed text-muted-foreground">{post.summary}</p>}
        <div className="text-muted-foreground">
          <PostMeta post={post} />
        </div>
      </div>
      {post.coverUrl && (
        <img
          src={post.coverUrl}
          alt=""
          loading="lazy"
          className="aspect-16/10 w-24 shrink-0 rounded-lg object-cover md:w-42"
        />
      )}
    </article>
  )
}

export function Months({ months, selection }: Pick<Archives, 'months'> & { selection?: Archives['selection'] }) {
  const years = new Map<number, Archives['months']>()
  for (const row of months) {
    if (!years.has(row.year)) years.set(row.year, [])
    years.get(row.year)?.push(row)
  }
  const path = blogPath('archives')
  return (
    <nav className={section} aria-label="按月归档">
      <h2>
        <a href={path}>文章归档</a>
      </h2>
      {Array.from(years, ([year, rows]) => (
        <div key={year} className="flex flex-col gap-2">
          <strong>
            <a href={`${path}?year=${year}`}>{year} 年</a>
          </strong>
          {rows.map(({ month, count }) => (
            <a
              key={month}
              href={`${path}?year=${year}&month=${month}`}
              aria-current={year === selection?.year && month === selection.month ? 'page' : undefined}
              className="flex justify-between aria-current:font-semibold aria-current:underline"
            >
              {month} 月<span className="text-muted-foreground">{count}</span>
            </a>
          ))}
        </div>
      ))}
    </nav>
  )
}

function Pager({ list, path }: { list: List | Archives; path: string }) {
  const { page, total, limit } = list
  const end = Math.min(10000, Math.ceil(total / limit))
  if (page === 1 && end <= 1) return null
  function href(value: number) {
    const query = new URLSearchParams()
    if (list.kind === 'archives') {
      for (const [key, field] of Object.entries(list.selection)) query.set(key, String(field))
    }
    if (value > 1) query.set('page', String(value))
    return query.size ? `${path}?${query}` : path
  }
  return (
    <Pagination className="mt-8">
      <PaginationContent>
        {page > 1 && (
          <PaginationItem>
            <PaginationLink size="default" rel="prev" href={href(page - 1)}>
              上一页
            </PaginationLink>
          </PaginationItem>
        )}
        <PaginationItem>
          <PaginationLink isActive size="default" href={href(page)}>
            {page} / {end || 1}
          </PaginationLink>
        </PaginationItem>
        {page < end && (
          <PaginationItem>
            <PaginationLink size="default" rel="next" href={href(page + 1)}>
              下一页
            </PaginationLink>
          </PaginationItem>
        )}
      </PaginationContent>
    </Pagination>
  )
}

export function PostList({ list, path }: { list: List | Archives; path: string }) {
  const home = list.kind === 'list' && list.section === blogHome
  const term = list.kind === 'list' ? list.term : null
  return (
    <section className="min-w-0">
      <header className="mb-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="m-0 text-2xl font-semibold tracking-tight md:text-3xl">{home ? '全部文章' : list.title}</h1>
          <span className="text-sm text-muted-foreground">共 {list.total} 篇文章</span>
        </div>
        {term && 'description' in term && term.description && (
          <p className="m-0 text-muted-foreground">{term.description}</p>
        )}
        {list.kind === 'archives' ? (
          <ArchiveFilter path={path} selection={list.selection} />
        ) : list.section === 'tags' ? (
          <p className="m-0 text-muted-foreground">收录带有「{list.term.name}」标签的文章。</p>
        ) : (
          <nav className="flex flex-wrap gap-1" aria-label="分类">
            <ButtonLink variant={home ? 'secondary' : 'ghost'} href={blogPath()}>
              全部
            </ButtonLink>
            {list.categories.map(category => (
              <ButtonLink
                key={category.id}
                href={blogPath(`categories/${category.slug}`)}
                variant={term?.id === category.id ? 'secondary' : 'ghost'}
                aria-current={term?.id === category.id ? 'page' : undefined}
                className="h-auto max-w-full whitespace-normal"
              >
                {category.name}
              </ButtonLink>
            ))}
          </nav>
        )}
      </header>
      {list.items.map((post, index) => (
        <PostRow key={post.id} post={post} featured={home && list.page === 1 && index === 0} />
      ))}
      {!list.items.length && (
        <Empty>
          <EmptyDescription>这里还没有文章。</EmptyDescription>
        </Empty>
      )}
      <Pager path={path} list={list} />
    </section>
  )
}
