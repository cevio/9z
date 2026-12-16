import { definePageController, type PageCall, type PageErrorRenderer } from '@9z/gateway-shared'
import { resolveHome } from '@9z/home-shared'
import type { Context } from '@deepseek-ai/cordis'
import type { ModelCall } from '@ainess/model'
import { termSlug, entrySlug } from '../protocol/inputs.js'
import { blog, blogHome } from '../protocol/routes.js'
import { authors, viewer } from './viewer.js'
import { type Viewer, existing, BlogError } from '../models/operations.js'
import { latestPostLimit } from '../models/post-queries.js'
import type {} from '../services/blog-view.service.js'
import type { Home, Archives, Friends, LinesData, LinesInput } from '../protocol/views.js'

export interface LinesRequest {
  read: Context['models']['blogPublic']
  call: ModelCall<Viewer>
  data: PageCall['data']
}

export function listPageNumber([text = '1', ...extra]: readonly string[] = []) {
  return !extra.length && /^[1-9]\d{0,4}$/u.test(text) && Number(text) <= 10000 ? Number(text) : 0
}

function parseRoute(path: string) {
  const [kind, slug, ...extra] = path.split('/')
  if (extra.length || !slug) return
  if ((kind === 'posts' || kind === 'pages') && entrySlug.safeParse(slug).success) return { kind, slug } as const
  if ((kind === 'categories' || kind === 'tags') && termSlug.safeParse(slug).success) return { kind, slug } as const
}
type Route = NonNullable<ReturnType<typeof parseRoute>>

async function scopedContent({ kind, slug }: Route, { read, call, data }: LinesRequest) {
  if (kind === 'pages') {
    const item = existing(await read.readPage({ slug }, call))
    return { kind: 'pages', title: item.title, item } as const
  }
  const categories = await read.listCategories({}, call)
  if (kind === 'posts') {
    const target = { slug }
    const preview =
      data.method === 'HEAD' ||
      [data.headers.purpose, data.headers['sec-purpose']].some(values =>
        values?.some(value => value.includes('prefetch')),
      )
    const opened = preview
      ? { post: existing(await read.readPost(target, call)), engagement: null }
      : existing(await read.openPost(target, call))
    const [comments, connections] = await Promise.all([
      read.listComments({ postSlug: target.slug, order: 'desc', limit: 20 }, call),
      read.connections({ ...target, relatedLimit: 6 }, call),
    ])
    return {
      kind: 'posts',
      title: opened.post.title,
      ...opened,
      comments,
      connections: existing(connections),
      categories,
    } as const
  }
  const page = listPageNumber(data.rawQuery.page) || 1
  const listed = kind === 'categories' ? categories.find(c => c.slug === slug) : undefined
  const term = listed ?? existing(await (kind === 'categories' ? read.readCategory : read.readTag)({ slug }, call))
  const limit = 9
  const filter = kind === 'categories' ? { categorySlug: slug } : { tagSlug: slug }
  const result = await read.listPosts({ page, limit, ...filter }, call)
  if (!listed && 'description' in term) categories.push({ ...term, postCount: result.total })
  return {
    kind: 'list',
    title: kind === 'tags' ? `#${term.name}` : term.name,
    section: kind,
    term,
    limit,
    page,
    categories,
    ...result,
  } as const
}

type Main = Home | Archives | Friends | Awaited<ReturnType<typeof scopedContent>>
type Load = (request: LinesRequest) => Promise<Main>

async function loadLines(ctx: Context, load: Load, request: PageCall): Promise<LinesData> {
  const { data, signal } = request
  const caller = await viewer(ctx, data, signal)
  const call = { caller, signal }
  const read = ctx.models.blogPublic
  const body = await load({ read, data, call })
  const discovery = body.kind === 'list' || body.kind === 'posts'
  const [site, pages, recent, latest] = await Promise.all([
    resolveHome(ctx.micro, { signal }),
    read.listPages({}, call),
    discovery ? read.recentComments({ limit: 5 }, call) : [],
    body.kind === 'list' && body.section === blogHome && body.page === 1
      ? body.items.slice(0, latestPostLimit)
      : discovery
        ? read.latestPosts({}, call)
        : [],
  ])
  const project = await authors(
    ctx,
    [...recent.map(row => row.comment), ...(body.kind === 'posts' ? body.comments.items : [])],
    signal,
  )
  const main =
    body.kind === 'posts' ? { ...body, comments: { ...body.comments, items: body.comments.items.map(project) } } : body
  const name = site.title
  const title = [body.title, ...('page' in body && body.page > 1 ? [`第 ${body.page} 页`] : []), name].join(' · ')
  return {
    main,
    title,
    site: { name, footer: site.footer, links: site.links },
    path: data.requestTarget,
    access: caller?.userId ? ('user' as const) : caller?.unavailable ? ('unavailable' as const) : ('guest' as const),
    navigation: pages.filter(item => item.position === 'navigation' || item.position === 'both'),
    sidebar: pages.filter(item => item.position === 'sidebar' || item.position === 'both'),
    latest,
    recent: recent.map(({ comment, post }) => ({ comment: project(comment), post })),
  }
}

function renderLines(ctx: Context, input: LinesInput, signal: AbortSignal) {
  const { render, target } = ctx.blogView.lines
  return {
    status: 'error' in input ? input.error : 200,
    title: input.title,
    target,
    openStream: () => render({ target, input, identifierPrefix: '0', context: null, signal }),
  }
}

export const pageError: PageErrorRenderer =
  ctx =>
  ({ status, cause }, { signal }) => {
    if (cause instanceof BlogError) {
      if (cause.code === 'missing') status = 404
      if (cause.code === 'unavailable') status = 503
    }
    return renderLines(
      ctx,
      { error: status, title: status === 404 ? '页面不存在' : status === 403 ? '无权访问' : '页面暂时不可用' },
      signal,
    )
  }

export function linesPage(path: string, load: Load) {
  return definePageController(ctx => async request => {
    const { data, signal } = request
    if (data.namespace !== blog || data.path !== path || !['GET', 'HEAD'].includes(data.method)) return { status: 404 }
    return renderLines(ctx, await loadLines(ctx, load, request), signal)
  })
}

export const scopedPage = definePageController(ctx => async request => {
  const { data, signal } = request
  const route = parseRoute(data.path)
  if (data.namespace !== blog || !route || !['GET', 'HEAD'].includes(data.method)) return { status: 404 }
  return renderLines(ctx, await loadLines(ctx, input => scopedContent(route, input), request), signal)
})
