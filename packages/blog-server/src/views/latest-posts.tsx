import { ButtonLink } from '@9z/ui-shared/button-link'
import { Empty, EmptyDescription } from '@9z/ui-shared/empty'
import { Item, ItemGroup } from '@9z/ui-shared/item'
import { Separator } from '@9z/ui-shared/separator'
import ArrowRight from 'lucide-react/icons/arrow-right'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import type { latestPosts } from '../models/post-queries.js'
import { blogPath, latestPostsTitle, postPath } from '../protocol/routes.js'

type LatestPostsInput = Awaited<ReturnType<typeof latestPosts>>
const date = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })

export default function LatestPosts({ input: posts }: { input: LatestPostsInput }) {
  return (
    <section aria-label={latestPostsTitle} className="min-w-0">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="m-0 text-[21px]/tight font-semibold tracking-tight">{latestPostsTitle}</h2>
        <ButtonLink
          href={blogPath()}
          variant="ghost"
          className="group min-h-11 gap-1.5 px-0 text-muted-foreground hover:bg-transparent hover:text-foreground has-[>svg]:px-0"
        >
          全部日志
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
          />
        </ButtonLink>
      </div>
      {posts.length ? (
        <ItemGroup aria-label="最新日志列表">
          {posts.map((post, index) => (
            <li key={post.id}>
              {index > 0 && <Separator />}
              <Item asChild className="group border-0 p-0">
                <ButtonLink
                  href={postPath(post)}
                  aria-label={post.title}
                  variant="ghost"
                  className="flex h-auto min-h-14 w-full flex-nowrap justify-start gap-3 rounded-sm px-0 py-3 text-left whitespace-normal hover:bg-transparent! has-[>svg]:px-0 sm:gap-5"
                >
                  <span className="flex min-w-0 grow flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-6">
                    <span className="min-w-0 grow text-[15px] leading-relaxed font-medium text-pretty sm:text-base">
                      {post.title}
                    </span>
                    <time
                      className="shrink-0 font-mono text-xs font-normal text-muted-foreground tabular-nums"
                      dateTime={post.publishedAt.toISOString()}
                    >
                      {date.format(post.publishedAt).replaceAll('/', '.')}
                    </time>
                  </span>
                  <ArrowUpRight
                    aria-hidden="true"
                    strokeWidth={1.6}
                    className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none"
                  />
                </ButtonLink>
              </Item>
            </li>
          ))}
        </ItemGroup>
      ) : (
        <Empty>
          <EmptyDescription>暂无日志。</EmptyDescription>
        </Empty>
      )}
    </section>
  )
}
