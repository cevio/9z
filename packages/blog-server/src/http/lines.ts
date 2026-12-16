import { pageTitle } from '@9z/home-shared/site'
import { articlePageSize, reading, friendLinks } from '../protocol/configs.js'
import type { ConfigValues } from '@9z/configs-shared'
import { definePageController, joinCookieHeaders, type PageCall, type PageErrorRenderer } from '@9z/gateway-shared'
import { resolveHome, resolveHomeAccount, type HomeAccount } from '@9z/home-shared'
import { authStartLocation, AuthorizationScene } from '@9z/auth-center-shared/scene'
import type { Context } from '@deepseek-ai/cordis'
import type { ModelCall } from '@ainess/model'
import { termSlug, entrySlug } from '../protocol/inputs.js'
import { blog, blogHome, destination } from '../protocol/routes.js'
import { authors, viewer } from './viewer.js'
import { type Viewer, existing, BlogError } from '../models/operations.js'
import { latestPostLimit } from '../models/post-queries.js'
import type {} from '../services/blog-view.service.js'
import type { Home, Archives, Friends, LinesData, LinesInput } from '../protocol/views.js'

export interface LinesRequest {
  reading: ConfigValues<typeof reading>
  friendLinks: ConfigValues<typeof friendLinks>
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

async function scopedContent({ kind, slug }: Route, { read, call, data, reading: options }: LinesRequest) {
  if (kind === 'pages') {
    const item = existing(await read.readPage({ slug }, call))
    return { kind: 'pages', title: item.title, item } as const
  }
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
    } as const
  }
  const page = listPageNumber(data.rawQuery.page) || 1
  const term = existing(await (kind === 'categories' ? read.readCategory : read.readTag)({ slug }, call))
  const limit = articlePageSize(options.pageSize, kind)
  const filter = kind === 'categories' ? { categorySlug: slug } : { tagSlug: slug }
  const result = await read.listPosts({ page, limit, ...filter }, call)
  return {
    kind: 'list',
    title: kind === 'tags' ? `#${term.name}` : term.name,
    section: kind,
    term,
    limit,
    page,
    ...result,
  } as const
}

type Main = Home | Archives | Friends | Awaited<ReturnType<typeof scopedContent>>
type Load = (request: LinesRequest) => Promise<Main>

async function blogAccount(ctx: Context, { data, signal }: PageCall, caller: Viewer): Promise<HomeAccount> {
  if (caller?.unavailable) return { kind: 'unavailable' }
  const returnTo = data.requestTarget
  if (caller?.userId) {
    const account = await resolveHomeAccount(ctx.micro, joinCookieHeaders(data.headers.cookie), { signal })
    if (account.kind === 'member') return { ...account, logoutHref: destination(account.logoutHref, { returnTo }) }
    return { kind: 'unavailable' }
  }
  return { kind: 'guest', loginHref: authStartLocation(AuthorizationScene.Web, returnTo) }
}

async function loadLines(ctx: Context, load: Load, request: PageCall): Promise<LinesData> {
  const { data, signal } = request
  const caller = await viewer(ctx, data, signal)
  const call = { caller, signal }
  const read = ctx.models.blogPublic
  const preferences = ctx.businessConfigs.read(reading)
  const body = await load({
    read,
    data,
    call,
    reading: preferences,
    friendLinks: ctx.businessConfigs.read(friendLinks),
  })
  const [site, account, pages, categories, tags, months, recent, latest] = await Promise.all([
    resolveHome(ctx.micro, { signal }),
    blogAccount(ctx, request, caller),
    read.listPages({}, call),
    read.listCategories({}, call),
    read.listTags({}, call),
    body.kind === 'archives' ? body.months : read.archiveMonths({}, call),
    read.recentComments({ limit: preferences.recentCount }, call),
    body.kind === 'list' && body.section === blogHome && body.page === 1
      ? body.items.slice(0, latestPostLimit)
      : read.latestPosts({}, call),
  ])
  if (
    body.kind === 'list' &&
    body.section === 'categories' &&
    'description' in body.term &&
    !categories.some(item => item.id === body.term.id)
  )
    categories.push({ ...body.term, postCount: body.total })
  const project = await authors(
    ctx,
    [...recent.map(row => row.comment), ...(body.kind === 'posts' ? body.comments.items : [])],
    signal,
  )
  const main =
    body.kind === 'posts' ? { ...body, comments: { ...body.comments, items: body.comments.items.map(project) } } : body
  const title = pageTitle(site.site, body.title, ...('page' in body && body.page > 1 ? [`第 ${body.page} 页`] : []))
  return {
    main,
    title,
    site: { ...site.site, links: site.links },
    preferences,
    account,
    categories,
    tags,
    months,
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
