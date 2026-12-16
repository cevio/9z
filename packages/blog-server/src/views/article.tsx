import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import Eye from 'lucide-react/icons/eye'
import MessageCircle from 'lucide-react/icons/message-circle'
import type { LinesData } from '../protocol/views.js'
import { postPath } from '../protocol/routes.js'
import { Comments, Likes } from './interactions.js'
import { MarkdownContent } from './markdown.js'
import { PostMeta, Tags, link, muted } from './post-list.js'
import { readingInfo } from './reading.js'

type Detail = Extract<LinesData['main'], { kind: 'posts' }>

export function Article({
  main,
  access,
  preferences,
  loginHref,
}: Pick<LinesData, 'access' | 'preferences'> & { main: Detail; loginHref?: string }) {
  const { post, comments, engagement, connections } = main
  const { previousPost, nextPost, relatedPosts } = connections
  const { headings, minutes } = readingInfo(post.content)
  return (
    <>
      <article>
        <header className="mb-8 flex flex-col gap-4 border-b pb-6">
          <PostMeta post={post} />
          <h1 className="text-[29px]/[1.4] font-bold tracking-tight text-balance sm:text-[36px]">{post.title}</h1>
          <div className={`${muted} flex flex-wrap items-center gap-x-4 gap-y-2`}>
            <span>约 {minutes} 分钟读完</span>
            {engagement && (
              <span className="flex items-center gap-1.5" title="阅读量">
                <Eye className="size-4" />
                <span className="sr-only">阅读</span>
                {engagement.viewCount.toLocaleString('en-US')}
              </span>
            )}
            <a href="#comments" className={`${link} flex items-center gap-1.5`}>
              <MessageCircle className="size-4" />
              评论
            </a>
            {engagement && <Likes slug={post.slug} initial={engagement} loginHref={loginHref} />}
          </div>
        </header>
        <div className="lines-markdown mb-9 text-[16px] sm:text-[17px] [&_h2]:text-[1.4em] [&_h3]:text-[1.16em] [&_pre]:text-left">
          <MarkdownContent headings={headings}>{post.content}</MarkdownContent>
        </div>
        {post.tags.length > 0 && <Tags tags={post.tags} />}
        {(previousPost || nextPost) && (
          <nav aria-label="相邻文章" className="my-7 grid grid-cols-2 items-start gap-5 border-y py-6 text-sm/6">
            {previousPost && (
              <a href={postPath(previousPost)} className={`${link} flex flex-col gap-1`}>
                <span className="text-xs text-muted-foreground">← 上一篇</span>
                {previousPost.title}
              </a>
            )}
            {nextPost && (
              <a href={postPath(nextPost)} className={`${link} col-start-2 flex flex-col gap-1 text-right`}>
                <span className="text-xs text-muted-foreground">下一篇 →</span>
                {nextPost.title}
              </a>
            )}
          </nav>
        )}
        {preferences.showRelated && relatedPosts.length > 0 && (
          <section className="mt-7 flex flex-col gap-3.5">
            <h2 className="mb-1 text-xl font-semibold">相关文章</h2>
            {relatedPosts.map(item => (
              <a
                key={item.id}
                className={`${link} flex items-center justify-between gap-3 text-[15px]`}
                href={postPath(item)}
              >
                {item.title}
                <ArrowUpRight className="size-4 shrink-0" />
              </a>
            ))}
          </section>
        )}
      </article>
      <Comments
        enabled={preferences.comments}
        review={preferences.review}
        slug={post.slug}
        initial={comments}
        access={access}
        loginHref={loginHref}
      />
    </>
  )
}
