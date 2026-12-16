import { SiteMetadata } from '@9z/home-shared/site-metadata'
import { Avatar, AvatarFallback, AvatarImage } from '@9z/ui-shared/avatar'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@9z/ui-shared/collapsible'
import { Empty, EmptyDescription, EmptyTitle } from '@9z/ui-shared/empty'
import { SiteAvatar } from '@9z/ui-shared/site-header'
import { cn } from 'cn'
import ArrowLeft from 'lucide-react/icons/arrow-left'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import ChevronDown from 'lucide-react/icons/chevron-down'
import Compass from 'lucide-react/icons/compass'
import Globe from 'lucide-react/icons/globe'
import { commentAuthorName, type Friends, type LinesData, type LinesInput } from '../protocol/views.js'
import { blogPath, destination, postPath } from '../protocol/routes.js'
import { Article } from './article.js'
import { Frame } from './frame.js'
import { MarkdownContent } from './markdown.js'
import { archiveHref, BlogDate, link, muted, PageHeading, PostList, Tags } from './post-list.js'

function SideTitle({ children, href }: { children: string; href?: string }) {
  return (
    <h2 className="text-[15px] font-semibold tracking-tight">
      {href ? (
        <a href={href} className={`${link} flex items-center justify-between gap-2`}>
          {children}
          <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" />
        </a>
      ) : (
        children
      )}
    </h2>
  )
}

function Months({ months, main }: Pick<LinesData, 'months' | 'main'>) {
  const selected = main.kind === 'archives' ? main.selection : undefined
  const years = new Map<number, typeof months>()
  for (const row of months) {
    if (!years.has(row.year)) years.set(row.year, [])
    years.get(row.year)?.push(row)
  }
  return (
    <nav aria-label="按月归档" className="flex flex-col gap-4">
      <SideTitle href={blogPath('archives')}>文章归档</SideTitle>
      {Array.from(years, ([year, rows]) => (
        <div key={year} className="flex flex-col gap-2.5">
          <a className={`${link} text-sm font-medium tabular-nums`} href={archiveHref(year)}>
            {year}
          </a>
          <div className="flex flex-wrap gap-1.5">
            {rows.map(({ month, count }) => {
              const active = year === selected?.year && month === selected.month
              const label = `${year} 年 ${month} 月`
              return (
                <ButtonLink
                  key={month}
                  aria-label={label}
                  title={`${label} · ${count} 篇`}
                  href={archiveHref(year, month)}
                  size="icon-sm"
                  variant={active ? 'default' : 'outline'}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'text-xs tabular-nums shadow-none',
                    !active && 'text-muted-foreground hover:border-foreground hover:bg-transparent',
                  )}
                >
                  {String(month).padStart(2, '0')}
                </ButtonLink>
              )
            })}
          </div>
        </div>
      ))}
    </nav>
  )
}

function Discovery({ data }: { data: LinesData }) {
  const { main, sidebar, categories, tags, recent, latest, months } = data
  const category = main.kind === 'list' && main.section === 'categories' ? main.term.id : null
  return (
    <div className="flex min-w-0 flex-col divide-y [&>*]:py-7 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
      {sidebar.map(item => (
        <section key={item.id} className="flex flex-col gap-2.5">
          <SideTitle href={blogPath(`pages/${item.slug}`)}>{item.title}</SideTitle>
          <p className="text-sm/7 text-foreground/70">{item.summary}</p>
        </section>
      ))}
      {categories.length > 0 && (
        <section className="flex flex-col gap-3">
          <SideTitle>分类</SideTitle>
          {categories.map(c => (
            <a
              key={c.id}
              className={
                link +
                ' flex items-center justify-between gap-2 text-sm text-foreground/75 aria-[current=page]:font-semibold aria-[current=page]:text-foreground'
              }
              aria-current={category === c.id ? 'page' : undefined}
              href={blogPath(`categories/${c.slug}`)}
            >
              {c.name}
              <span className="text-xs text-muted-foreground tabular-nums">{c.postCount}</span>
            </a>
          ))}
        </section>
      )}
      {tags.length > 0 && (
        <section className="flex flex-col gap-4">
          <SideTitle>标签</SideTitle>
          <Tags tags={tags} />
        </section>
      )}
      {recent.length > 0 && (
        <section className="flex flex-col gap-4">
          <SideTitle>最新评论</SideTitle>
          {recent.map(({ comment, post }) => (
            <a key={comment.id} href={`${postPath(post)}#comments`} className="group flex min-w-0 flex-col gap-1.5">
              <span className="flex items-center gap-2 text-[13px] font-medium">
                <SiteAvatar src={comment.user.avatar} size="sm" className="size-5" />
                {commentAuthorName(comment.user)}
              </span>
              <span className="line-clamp-2 text-[13px]/6 text-foreground/75 group-hover:text-foreground">
                {comment.content.slice(0, 120)}
              </span>
              <span className="truncate text-xs text-muted-foreground">{post.title}</span>
            </a>
          ))}
        </section>
      )}
      {latest.length > 0 && (
        <section className="flex flex-col gap-3.5">
          <SideTitle>最新文章</SideTitle>
          {latest.map(post => (
            <a key={post.id} href={postPath(post)} className={`${link} text-sm/6 text-foreground/75`}>
              {post.title}
            </a>
          ))}
        </section>
      )}
      {months.length > 0 && <Months months={months} main={main} />}
    </div>
  )
}

function FriendList({ items, settings }: Friends) {
  const groups = new Map<string, typeof items>()
  for (const item of items) {
    const name = settings.sections ? Array.from(item.name)[0].toLocaleUpperCase() : ''
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)?.push(item)
  }
  return (
    <>
      <PageHeading title="友链" count={`共 ${items.length} 个站点`} />
      {!items.length && (
        <Empty>
          <EmptyDescription>暂无友链。</EmptyDescription>
        </Empty>
      )}
      {Array.from(groups, ([name, links]) => (
        <section key={name} className="mb-7">
          {name && <h2 className="mb-1 text-xl font-semibold">{name}</h2>}
          <div className="grid gap-x-10 sm:grid-cols-2">
            {links.map(item => (
              <a
                key={item.id}
                href={item.url}
                rel="noopener noreferrer"
                target="_blank"
                className="group flex min-w-0 items-start gap-3.5 border-t py-5"
              >
                {settings.icon && (
                  <Avatar className="size-10 rounded-xl border after:rounded-xl">
                    {item.logoUrl && (
                      <AvatarImage
                        className="rounded-xl object-cover"
                        src={item.logoUrl}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        alt=""
                      />
                    )}
                    <AvatarFallback className="rounded-xl bg-muted/40 text-foreground">
                      <Globe className="size-5" strokeWidth={1.6} />
                    </AvatarFallback>
                  </Avatar>
                )}
                <div className="grid min-w-0 flex-1 gap-1">
                  <h3 className="text-base font-semibold underline-offset-4 group-hover:underline">{item.name}</h3>
                  <span className={muted}>{new URL(item.url).hostname}</span>
                  {item.description && <p className="text-sm/6 text-foreground/70">{item.description}</p>}
                </div>
                <ArrowUpRight className="mt-1 size-4 shrink-0 text-muted-foreground" />
              </a>
            ))}
          </div>
        </section>
      ))}
    </>
  )
}

function Content({ data }: { data: LinesData }) {
  const { main, access, account, preferences } = data
  switch (main.kind) {
    case 'archives':
    case 'list':
      return <PostList list={main} path={data.path.split('?')[0]} categories={data.categories} />
    case 'friends':
      return <FriendList {...main} />
    case 'pages':
      return (
        <article className="max-w-[44rem]">
          <PageHeading title={main.title} note={main.item.summary} />
          <span className={muted}>
            更新于 <BlogDate date={main.item.updatedAt} />
          </span>
          <div className="lines-markdown mt-8 mb-12 text-[17px]">
            <MarkdownContent>{main.item.content}</MarkdownContent>
          </div>
          <ButtonLink size="sm" variant="outline" href={blogPath()}>
            <ArrowLeft data-icon="inline-start" />
            返回博客首页
          </ButtonLink>
        </article>
      )
    case 'posts':
      return (
        <Article
          key={main.post.id + access}
          main={main}
          preferences={preferences}
          access={access}
          loginHref={account.kind === 'guest' ? account.loginHref : undefined}
        />
      )
  }
}

function Metadata({ main, title, site, path }: LinesData) {
  const query: Record<string, string> = {}
  if (main.kind === 'archives') {
    for (const [key, value] of Object.entries(main.selection)) query[key] = String(value)
  }
  if ('page' in main && main.page > 1) query.page = String(main.page)
  const post = main.kind === 'posts' ? main.post : null
  const description = (main.kind === 'pages' ? main.item.summary : post?.summary) || site.description || title
  const schema = post && {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description,
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
  }
  return (
    <>
      <SiteMetadata
        site={site}
        title={title}
        path={destination(path.split('?', 1)[0], query)}
        article={!!post}
        detail={!!post || main.kind === 'pages'}
        summary={main.kind === 'pages' ? main.item.summary : post?.summary}
      />
      {post && <meta property="article:published_time" content={post.publishedAt.toISOString()} />}
      {post && <meta property="article:modified_time" content={post.updatedAt.toISOString()} />}
      {schema && <script type="application/ld+json">{JSON.stringify(schema).replaceAll('<', '\\u003c')}</script>}
    </>
  )
}

export default function Lines({ input }: { input: LinesInput }) {
  if ('error' in input)
    return (
      <main data-lines="" data-ui-theme="site" className="mx-auto max-w-xl px-5 py-24 text-center font-home">
        <meta name="robots" content="noindex, nofollow" />
        <Empty>
          <EmptyTitle>
            <h1 className="text-2xl font-semibold">
              {input.error} · {input.title}
            </h1>
          </EmptyTitle>
          <ButtonLink variant="outline" size="sm" href={blogPath()}>
            <ArrowLeft />
            返回博客首页
          </ButtonLink>
        </Empty>
      </main>
    )
  const { site, navigation, path, account } = input
  const side = <Discovery data={input} />
  const visible = [input.sidebar, input.categories, input.tags, input.latest, input.recent, input.months].some(
    items => items.length > 0,
  )
  return (
    <Frame site={site} navigation={navigation} path={path} account={account}>
      <Metadata {...input} />
      <div
        className={cn(
          'grid min-w-0 items-start',
          visible && 'lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-x-16 xl:gap-x-20',
        )}
      >
        <div className="min-w-0">
          <Content data={input} />
          {visible && (
            <Collapsible key={path} className="mt-8 lg:hidden">
              <CollapsibleTrigger asChild>
                <Button variant="outline" size="sm" className="group min-h-10 w-full justify-between">
                  <Compass data-icon="inline-start" />
                  内容发现
                  <ChevronDown className="group-data-[state=open]:rotate-180" />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-6">{side}</CollapsibleContent>
            </Collapsible>
          )}
        </div>
        {visible && (
          <aside
            className={cn(
              'min-w-0 max-lg:hidden',
              input.main.kind === 'posts' &&
                'sticky top-6 max-h-[calc(100dvh-6rem)] overflow-y-auto pr-1 [scrollbar-width:thin]',
            )}
          >
            {side}
          </aside>
        )}
      </div>
    </Frame>
  )
}
