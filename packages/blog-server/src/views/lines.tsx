import { ButtonLink } from '@9z/ui-shared/button-link'
import { Empty, EmptyDescription } from '@9z/ui-shared/empty'
import type { LinesData, LinesInput } from '../protocol/views.js'
import { blogHome, blogPath, postPath } from '../protocol/routes.js'
import { Article } from './article.js'
import { Frame } from './frame.js'
import { Comments, Likes } from './interactions.js'
import { MarkdownContent } from './markdown.js'
import { columns, Months, PostList, PostMeta, section } from './post-list.js'
import { readingInfo } from './reading.js'

function Intro({ site, sidebar }: LinesData) {
  const [intro] = sidebar
  return (
    <section className={section}>
      <h2>{intro?.title ?? site.name}</h2>
      {intro && <p className="m-0 text-muted-foreground">{intro.summary}</p>}
      <a href={intro ? blogPath(`pages/${intro.slug}`) : '/'}>{intro ? '了解更多' : '站点首页'} →</a>
    </section>
  )
}

function Discovery({ data }: { data: LinesData }) {
  const { main, sidebar, latest, recent } = data
  if (main.kind !== 'list' && main.kind !== 'posts') return null
  const home = main.kind === 'list' && main.section === blogHome
  return (
    <div className="flex flex-col gap-8">
      <Intro {...data} />
      {sidebar.slice(1).map(page => (
        <section className={section} key={page.id}>
          <h2>{page.title}</h2>
          <p className="m-0 text-muted-foreground">{page.summary}</p>
          <a href={blogPath(`pages/${page.slug}`)}>了解更多 →</a>
        </section>
      ))}
      {!!main.categories.length && (
        <section className={section}>
          <h2>分类</h2>
          {main.categories.map(category => (
            <a key={category.id} href={blogPath(`categories/${category.slug}`)} className="flex justify-between gap-2">
              {category.name}
              <span className="text-muted-foreground">{category.postCount}</span>
            </a>
          ))}
        </section>
      )}
      {!!latest.length && (
        <section className={section}>
          <h2>最新文章</h2>
          {latest.map(post => (
            <a key={post.id} href={postPath(post)}>
              {post.title}
            </a>
          ))}
        </section>
      )}
      {!!recent.length && (
        <section className={section}>
          <h2>最新评论</h2>
          {recent.map(({ comment, post }) => (
            <a key={comment.id} href={`${postPath(post)}#comments`}>
              <strong>{comment.user.displayName || '读者'}</strong>
              <span className="line-clamp-2">{comment.content.slice(0, 120)}</span>
              <span className="line-clamp-1 text-xs text-muted-foreground">{post.title}</span>
            </a>
          ))}
        </section>
      )}
      {home && !!main.tags.length && (
        <section className={section}>
          <h2>标签</h2>
          <div className="flex flex-wrap gap-3">
            {main.tags.map(tag => (
              <a key={tag.id} href={blogPath(`tags/${tag.slug}`)}>
                #{tag.name}
              </a>
            ))}
          </div>
        </section>
      )}
      {home && !!main.months.length && <Months months={main.months} />}
    </div>
  )
}

function Content({ data }: { data: LinesData }) {
  const { main, access } = data
  const path = data.path.split('?')[0]
  switch (main.kind) {
    case 'archives':
    case 'list':
      return (
        <div className={columns}>
          <PostList list={main} path={path} />
          {main.kind === 'archives' ? (
            <Months months={main.months} selection={main.selection} />
          ) : (
            <aside className={main.section === blogHome ? 'max-lg:hidden' : undefined}>
              <Discovery data={data} />
            </aside>
          )}
        </div>
      )
    case 'friends':
      return (
        <>
          <h1 className="mt-0 text-3xl">友链</h1>
          <p className="text-muted-foreground">共 {main.items.length} 个站点</p>
          {!main.items.length && (
            <Empty>
              <EmptyDescription>暂无友链。</EmptyDescription>
            </Empty>
          )}
          <div className="grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
            {main.items.map(link => (
              <a
                key={link.id}
                className="flex gap-4 border-0 border-b border-solid border-border py-5"
                href={link.url}
                rel="noopener noreferrer"
                target="_blank"
              >
                {link.logoUrl ? (
                  <img alt="" loading="lazy" src={link.logoUrl} className="size-12 rounded-lg object-cover" />
                ) : (
                  <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-muted text-xl">
                    {Array.from(link.name)[0]}
                  </span>
                )}
                <div className="flex flex-col gap-1">
                  <strong>{link.name}</strong>
                  <span className="text-sm text-muted-foreground">{new URL(link.url).hostname}</span>
                  {link.description && <span className="text-sm/relaxed">{link.description}</span>}
                </div>
              </a>
            ))}
          </div>
        </>
      )
    case 'pages':
      return (
        <div className={columns}>
          <article className="min-w-0">
            <h1 className="mt-0 text-3xl">{main.title}</h1>
            <p className="text-lg/relaxed text-muted-foreground">{main.item.summary}</p>
            <time className="text-sm text-muted-foreground" dateTime={main.item.updatedAt.toISOString()}>
              更新于 {main.item.updatedAt.toLocaleDateString('zh-CN')}
            </time>
            <div className="lines-markdown my-8">
              <MarkdownContent>{main.item.content}</MarkdownContent>
            </div>
            <ButtonLink variant="outline" href={blogPath()}>
              返回博客首页
            </ButtonLink>
          </article>
          <Intro {...data} />
        </div>
      )
    case 'posts': {
      const { post, engagement, connections, comments } = main
      const { previousPost, nextPost, relatedPosts } = connections
      const { headings, minutes } = readingInfo(post.content)
      const header = (
        <header className="flex flex-col gap-4 border-0 border-b border-solid border-border pb-6">
          <h1 className="m-0 text-3xl/snug tracking-tight text-balance md:text-4xl/snug">{post.title}</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
            <PostMeta post={post} />
            <span>约 {minutes} 分钟读完</span>
            {engagement && <Likes key={post.id} initial={engagement} slug={post.slug} />}
          </div>
        </header>
      )
      return (
        <Article
          key={`${post.id}-${access}`}
          headings={headings}
          header={header}
          comments={<Comments slug={post.slug} initial={comments} access={access} />}
          discovery={<Discovery data={data} />}
        >
          <div className="lines-markdown my-8 text-[1.06rem]">
            <MarkdownContent headings={headings}>{post.content}</MarkdownContent>
          </div>
          <div className="mb-7 flex flex-wrap gap-4 text-sm">
            {post.tags.map(tag => (
              <a key={tag.id} href={blogPath(`tags/${tag.slug}`)}>
                #{tag.name}
              </a>
            ))}
          </div>
          {(previousPost || nextPost) && (
            <nav
              className="flex justify-between gap-6 border-0 border-y border-solid border-border py-6"
              aria-label="相邻文章"
            >
              {previousPost && <a href={postPath(previousPost)}>← 上一篇 · {previousPost.title}</a>}
              {nextPost && (
                <a className="ml-auto text-right" href={postPath(nextPost)}>
                  下一篇 · {nextPost.title} →
                </a>
              )}
            </nav>
          )}
          {!!relatedPosts.length && (
            <section className={`mt-6 ${section}`}>
              <h2>相关文章</h2>
              {relatedPosts.map(item => (
                <a key={item.id} href={postPath(item)}>
                  {item.title}
                </a>
              ))}
            </section>
          )}
        </Article>
      )
    }
  }
}

function Metadata({ main, title }: LinesData) {
  const post = main.kind === 'posts' ? main.post : null
  const description = (main.kind === 'pages' ? main.item.summary : post?.summary) || title
  const image = post?.coverUrl
  const schema = post && {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description,
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    image: image || undefined,
  }
  return (
    <>
      <meta name="description" content={description} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:type" content={post ? 'article' : 'website'} />
      <meta name="twitter:card" content={image ? 'summary_large_image' : 'summary'} />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      {image && <meta property="og:image" content={image} />}
      {image && <meta name="twitter:image" content={image} />}
      {post && <meta property="article:published_time" content={post.publishedAt.toISOString()} />}
      {post && <meta property="article:modified_time" content={post.updatedAt.toISOString()} />}
      {schema && <script type="application/ld+json">{JSON.stringify(schema).replaceAll('<', '\\u003c')}</script>}
    </>
  )
}

export default function Lines({ input }: { input: LinesInput }) {
  if ('error' in input)
    return (
      <main data-ui-theme="site" className="mx-auto max-w-xl px-5 py-24 text-center font-home">
        <meta name="robots" content="noindex, nofollow" />
        <h1>
          {input.error} · {input.title}
        </h1>
        <ButtonLink href={blogPath()}>返回博客首页</ButtonLink>
      </main>
    )
  const { site, navigation, path, access } = input
  return (
    <Frame site={site} navigation={navigation} path={path} access={access}>
      <Metadata {...input} />
      <Content data={input} />
    </Frame>
  )
}
