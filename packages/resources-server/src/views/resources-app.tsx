'use client'

import { useState, type ReactNode, type CSSProperties } from 'react'
import { footerLink, SiteFooter } from '@9z/home-shared/site-footer'
import { Badge } from '@9z/ui-shared/badge'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@9z/ui-shared/breadcrumb'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Card } from '@9z/ui-shared/card'
import { Empty, EmptyDescription, EmptyMedia } from '@9z/ui-shared/empty'
import { Input } from '@9z/ui-shared/input'
import { Pagination, PaginationContent, PaginationItem, PaginationLink } from '@9z/ui-shared/pagination'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@9z/ui-shared/select'
import {
  ArchiveIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowTopRightIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CrossCircledIcon,
  DownloadIcon,
  EnvelopeClosedIcon,
  ExclamationTriangleIcon,
  ExternalLinkIcon,
  GlobeIcon,
  HeartIcon,
  Link2Icon,
  MagnifyingGlassIcon,
  PlayIcon,
  RocketIcon,
  VideoIcon,
} from '@radix-ui/react-icons'
import type { DirectoryPage, ResourcesInitial, PublicEntry } from '../protocol/views.js'
import { projectPath, categoryPath, searchLimit, resourceSearch } from '../protocol/routes.js'
import { resourcePresentationColors } from '../protocol/theme.js'
import ResourceCover from './resource-cover.js'
import { ResourceDialog } from './resource-dialog.js'
import { MissingDirectory } from './resource-illustrations.js'

const categoryIcons = [RocketIcon, MagnifyingGlassIcon, HeartIcon, GlobeIcon, Link2Icon]
const categoryColors = ['#6664bf', '#507ea4', '#bc7853', '#568a72', '#b9627c']
const categoryBackgrounds = ['#efedfb', '#eaf3f9', '#fcf0e7', '#eaf5ee', '#faeaf0']
type CategoryPage = Extract<DirectoryPage, { status: 'category' }>['data']

export default function ResourcesApp({ initial }: { initial: ResourcesInitial }) {
  if (initial.status === 'project' || initial.status === 'category')
    return (
      <div id="top" data-ui-theme="site" className="flex min-h-dvh flex-col bg-[#faf9fb]">
        <Directory initial={initial} />
        <div className="mx-auto w-full max-w-[1240px] px-5 pt-[42px] md:px-7">
          <footer className="@container/page border-t pt-6 pb-12 font-home antialiased">
            <SiteFooter
              site={initial.site}
              icons={{ mail: EnvelopeClosedIcon, external: ArrowTopRightIcon }}
              backToTop={
                <ButtonLink href="#top" variant="ghost" className={footerLink}>
                  返回顶部
                  <ArrowUpIcon aria-hidden data-icon="inline-end" />
                </ButtonLink>
              }
            />
          </footer>
        </div>
      </div>
    )
  const missing = initial.status === 'missing'
  return (
    <main className="resources-page min-h-screen bg-[#fafafa]" data-ui-theme="site">
      <Empty className="gap-2 rounded-none bg-[#f5f5f5] px-8 py-12">
        <EmptyMedia className="mb-4">
          {missing ? (
            <MissingDirectory />
          ) : (
            <ExclamationTriangleIcon aria-hidden className="size-[72px] text-[#faad14]" />
          )}
        </EmptyMedia>
        <h1 className="text-2xl font-normal text-black/88">
          {missing ? '这个资源栏目暂时找不到了' : '资源暂时无法打开'}
        </h1>
        <EmptyDescription className="leading-[22px] text-black/45">
          {missing ? '请检查地址，或联系分享链接的人。' : '请稍后刷新重试。'}
        </EmptyDescription>
      </Empty>
    </main>
  )
}

function SearchBar({ slug, query }: { slug: string; query: string }) {
  const [value, setValue] = useState(query)
  return (
    <search className="resources-search">
      <form
        className="relative flex"
        onSubmit={event => {
          event.preventDefault()
          window.location.assign(projectPath(slug, resourceSearch(value)))
        }}
      >
        <div className="relative min-w-0 flex-1">
          <Input
            placeholder="搜索资源，找到想要的"
            aria-label="搜索资源"
            value={value}
            onChange={event => setValue(event.target.value)}
            maxLength={searchLimit}
            className="h-11 rounded-l-[14px] rounded-r-none border-[#e8e6ec] pr-[27px] pl-[11px] leading-6 shadow-none placeholder:text-black/25 hover:border-primary focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/10 md:text-base"
          />
          {value && (
            <Button
              variant="ghost"
              size="icon-xs"
              className="absolute top-2.5 right-[5px] rounded-full text-black/25 hover:text-black/50"
              aria-label="清空关键词"
              onClick={() => window.location.assign(projectPath(slug))}
            >
              <CrossCircledIcon aria-hidden className="size-3.5" />
            </Button>
          )}
        </div>
        <Button
          type="submit"
          aria-label="搜索"
          className="-ml-px h-11 rounded-l-none rounded-r-[14px] px-4 text-base font-normal text-white"
        >
          <span>搜 索</span>
        </Button>
      </form>
    </search>
  )
}

function CategoryPagination({ data }: { data: CategoryPage }) {
  const { project, category, page, size, total, query } = data
  const href = (target: number, count = size) =>
    categoryPath(project.slug, category.slug, { page: target, size: count, query })
  const last = Math.max(1, Math.min(10_000, Math.ceil(total / size)))
  const current = Math.min(page, last)
  const first = Math.max(1, Math.min(current - 2, last - 4))
  const pages = Array.from({ length: Math.min(5, last) }, (_, index) => first + index)
  if (first > 1) pages.unshift(1)
  if (first + 4 < last) pages.push(last)
  const arrow = (back: boolean) => {
    const Icon = back ? ChevronLeftIcon : ChevronRightIcon
    const target = back ? Math.min(page - 1, last) : page + 1
    const label = back ? '上一页' : '下一页'
    return (
      <PaginationItem>
        {target < 1 || target > last ? (
          <Button size="icon-sm" variant="ghost" aria-label={label} disabled className="disabled:opacity-25">
            <Icon aria-hidden className="size-3.5" />
          </Button>
        ) : (
          <PaginationLink href={href(target)} aria-label={label} size="icon-sm">
            <Icon aria-hidden className="size-3.5" />
          </PaginationLink>
        )}
      </PaginationItem>
    )
  }
  return (
    <div className="mt-2.5 flex flex-wrap items-center justify-center gap-4">
      <Pagination className="mx-0 w-auto">
        <PaginationContent className="flex-wrap justify-center gap-2">
          {arrow(true)}
          {pages.map((p, index) => (
            <PaginationItem key={p} className="flex gap-2">
              {index > 0 && p - pages[index - 1] > 1 && (
                <PaginationLink
                  size="icon-sm"
                  href={href(p === last ? Math.min(last, current + 5) : Math.max(1, current - 5))}
                  aria-label={p === last ? '向后五页' : '向前五页'}
                >
                  …
                </PaginationLink>
              )}
              <PaginationLink
                isActive={p === page}
                size="icon-sm"
                href={href(p)}
                className="w-auto min-w-8 rounded-[12px] px-1.5 font-normal shadow-none aria-[current=page]:border-primary aria-[current=page]:font-semibold aria-[current=page]:text-primary"
              >
                {p}
              </PaginationLink>
            </PaginationItem>
          ))}
          {arrow(false)}
        </PaginationContent>
      </Pagination>
      <Select value={String(size)} onValueChange={next => window.location.assign(href(1, Number(next)))}>
        <SelectTrigger
          size="sm"
          icon={<ChevronDownIcon aria-hidden className="size-4 opacity-50" />}
          aria-label="每页显示数量"
          className="w-[120px] rounded-[12px] border-[#e8e6ec] bg-white px-[11px] shadow-none [&_svg]:size-3"
        >
          <SelectValue>每页 {size} 条</SelectValue>
        </SelectTrigger>
        <SelectContent
          data-ui-theme="site"
          scrollUpIcon={<ChevronUpIcon aria-hidden className="size-4" />}
          scrollDownIcon={<ChevronDownIcon aria-hidden className="size-4" />}
        >
          {[...new Set([6, 12, 18, size])]
            .sort((a, b) => a - b)
            .map(value => (
              <SelectItem key={value} value={String(value)} indicator={<CheckIcon aria-hidden className="size-4" />}>
                每页 {value} 条
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function NoEntries({ search = false }: { search?: boolean }) {
  const Icon = search ? MagnifyingGlassIcon : ArchiveIcon
  return (
    <Empty className="mx-2 gap-2 p-0 md:p-0" style={{ paddingBlock: search ? 50 : 0 }}>
      <EmptyMedia className="mb-0 h-[110px] text-muted-foreground/50">
        <Icon aria-hidden className="size-16" />
      </EmptyMedia>
      <EmptyDescription className="leading-[22px] text-black/45">
        {search ? '没有找到相关资源，试试其他关键词吧' : '好资源正在整理中，过会儿再来看看'}
      </EmptyDescription>
    </Empty>
  )
}

function Directory({ initial }: { initial: DirectoryPage }) {
  const { project, query } = initial.data
  const colors = resourcePresentationColors(project.themeColor)
  const categoryPage = initial.status === 'category' ? initial.data : undefined
  const sections = initial.status === 'project' ? initial.data.sections : []
  const categories = categoryPage?.categories ?? sections.map(section => section.category)
  const [selected, setSelected] = useState<{ entry: PublicEntry; trigger: HTMLElement } | null>(null)
  const home = projectPath(project.slug)

  function action(entry: PublicEntry, className: string, children: ReactNode, label?: string, style?: CSSProperties) {
    const props = { className, style, 'aria-label': label }
    return entry.direct ? (
      <ButtonLink variant="ghost" {...props} href={entry.direct.url} target="_blank" rel="noopener noreferrer">
        {children}
      </ButtonLink>
    ) : (
      <Button
        variant="ghost"
        {...props}
        aria-haspopup="dialog"
        onClick={event => setSelected({ entry, trigger: event.currentTarget })}
      >
        {children}
      </Button>
    )
  }

  function cards(entries: PublicEntry[]) {
    if (!entries.length) return <NoEntries search />
    return (
      <div className={project.supportsImages ? 'resources-grid resources-posters' : 'resources-grid'}>
        {entries.map(entry =>
          project.supportsImages ? (
            <Card
              key={entry.id}
              role="article"
              aria-label={entry.title}
              data-resource-layout="poster"
              className="min-w-0 gap-[7px] rounded-[14px] border-0 bg-transparent p-0 text-inherit shadow-none"
            >
              {action(
                entry,
                'resource-poster-button mb-1.5 block h-auto w-full border-0 p-0 text-left',
                <ResourceCover key={entry.coverUrl} entry={entry}>
                  {entry.badge && (
                    <Badge className="absolute top-[9px] left-[9px] max-w-[calc(100%-18px)] rounded-[5px] bg-[rgba(22,25,37,.72)] px-[7px] py-0.5 text-[11px] leading-5 font-normal text-white">
                      {entry.badge}
                    </Badge>
                  )}
                </ResourceCover>,
                `获取《${entry.title}》资源`,
              )}
              <strong className="truncate text-[16px] font-semibold">{entry.title}</strong>
              <p className="line-clamp-2 min-h-[3.2em] text-[12px] leading-[1.6] text-[#73737f]">{entry.description}</p>
              <div className="flex items-center justify-between pt-0.5">
                <span className="text-[11px] text-[#85838e]">{entry.linkCount} 个资源入口</span>
                {action(
                  entry,
                  'resource-action h-[var(--resources-poster-action-height)] rounded-md px-[5px]! text-[12px] font-semibold text-primary',
                  <>
                    <DownloadIcon aria-hidden className="size-3" />
                    获取资源
                  </>,
                )}
              </div>
            </Card>
          ) : (
            <Card
              key={entry.id}
              role="article"
              aria-label={entry.title}
              data-resource-layout="text"
              className="min-w-0 gap-[15px] rounded-[14px] border-[#ede7ee] p-5 text-inherit shadow-none"
            >
              <div className="flex items-center gap-3">
                <span
                  className="grid size-[42px] shrink-0 place-items-center rounded-[12px] text-primary"
                  style={{ background: colors.icon }}
                >
                  <Link2Icon aria-hidden className="size-[21px]" />
                </span>
                {action(
                  entry,
                  'resource-action h-auto min-w-0 shrink rounded-[12px] p-0 text-left text-[16px] leading-[1.65]! font-semibold whitespace-normal text-[#38313f]',
                  entry.title,
                )}
              </div>
              {entry.description && (
                <p className="line-clamp-2 text-[13px] leading-[1.8] text-[#77707f]">{entry.description}</p>
              )}
              <div className="flex items-center justify-between gap-2.5">
                <span className="text-[12px] text-[#8c818f]">
                  {entry.direct ? entry.direct.label : `${entry.linkCount} 个入口`}
                </span>
                {action(
                  entry,
                  'resource-action h-[var(--resources-text-action-height)] rounded-[12px] px-0! font-semibold text-primary',
                  entry.direct ? (
                    <>
                      打开链接
                      <ExternalLinkIcon aria-hidden className="size-3.5" />
                    </>
                  ) : (
                    <>
                      选择入口
                      <DownloadIcon aria-hidden className="size-3.5" />
                    </>
                  ),
                )}
              </div>
            </Card>
          ),
        )}
      </div>
    )
  }

  const heroEntries = [sections[0]?.items[0], sections[2]?.items[0], sections[3]?.items[0]].filter(
    (entry): entry is PublicEntry => Boolean(entry?.coverUrl),
  )
  const headline = project.headline || '好资源，慢慢挑。'
  const description = project.description || '发现值得收藏的好内容，按自己的节奏慢慢挑。'
  const comma = headline.indexOf('，')
  return (
    <div className="resources-page flex-1" style={{ '--primary': colors.primary } as CSSProperties}>
      <header className="border-b border-[#f0edf2] bg-white">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-[var(--resources-header-gap)] p-[var(--resources-header-padding)]">
          <a href={home} className="flex items-center gap-2.5">
            <span className="grid size-[38px] place-items-center rounded-[12px] bg-primary">
              <span className="grid size-[19px] place-items-center rounded-full bg-white text-primary">
                <PlayIcon aria-hidden className="size-3" />
              </span>
            </span>
            <span className="text-[21px] font-[750] tracking-[-0.5px]">
              ZLOOKS <span className="ml-1 font-medium">资源</span>
            </span>
          </a>
          <SearchBar slug={project.slug} query={query} />
          <span className="resources-desktop-only text-[12px] text-[#918b96]">
            <HeartIcon aria-hidden className="mr-[7px] inline size-3 align-[-0.125em] text-primary" />
            好资源，轻松找
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-[1240px] p-[var(--resources-main-padding)]">
        {!categoryPage && !query && (
          <section
            className="relative min-h-[var(--resources-hero-height)] overflow-hidden rounded-[22px]"
            style={{ background: colors.hero }}
          >
            <div className="relative z-2 flex w-[var(--resources-hero-content-width)] flex-col gap-[var(--resources-hero-gap)] p-[var(--resources-hero-padding)]">
              <span className="text-[12px] font-semibold text-[#a64e65]">
                <VideoIcon aria-hidden className="mr-[7px] inline size-3 align-[-0.125em]" />
                {project.name}
              </span>
              <h1 className="text-[length:var(--resources-headline-size)] leading-[1.35] font-semibold tracking-[-1px] text-[#473340]">
                {comma >= 0 ? (
                  <>
                    {headline.slice(0, comma + 1)}
                    <span className="resources-headline-tail">{headline.slice(comma + 1)}</span>
                  </>
                ) : (
                  headline
                )}
              </h1>
              <p className="resources-hero-description text-[length:var(--resources-description-size)] leading-[1.9] text-[#8c6778]">
                {description}
              </p>
              <ButtonLink
                href="#categories"
                className="mt-0.5 h-11 max-w-full self-start rounded-[14px] px-[23px]! text-[16px] font-normal text-white"
              >
                <span className="truncate">{project.actionLabel || '去看看'}</span>
                <ArrowRightIcon aria-hidden />
              </ButtonLink>
            </div>
            {project.supportsImages && (
              <div className="pointer-events-none absolute top-[var(--resources-posters-top)] right-[var(--resources-posters-right)] h-[310px] w-[var(--resources-posters-width)]">
                {heroEntries.map((entry, index) => (
                  <div key={entry.id}>
                    {action(
                      entry,
                      'resource-hero-poster absolute block h-auto w-[var(--resources-hero-cover-width)] p-0',
                      <ResourceCover
                        key={entry.coverUrl}
                        entry={entry}
                        style={{
                          border: '5px solid rgba(255,255,255,.9)',
                          boxShadow: '0 18px 32px rgba(105,66,83,.15)',
                        }}
                      />,
                      `获取《${entry.title}》资源`,
                      {
                        left: `calc(var(--resources-hero-cover-step) * ${index})`,
                        top: index === 1 ? 22 : 54,
                        transform: `rotate(${[-13, 3, 15][index]}deg)`,
                      },
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
        <nav
          id="categories"
          aria-label="资源分类"
          className="flex scroll-mt-6 flex-wrap items-center gap-[var(--resources-nav-gap)]"
          style={{ marginBlock: 'var(--resources-nav-margin)' }}
        >
          <span className="mr-[var(--resources-nav-label-margin)] text-[13px] font-semibold text-[#817b87]">
            找点什么
          </span>
          <ButtonLink
            href={home}
            variant={categoryPage ? 'ghost' : 'default'}
            aria-label="全部"
            aria-current={categoryPage ? undefined : 'page'}
            className="resource-action h-[var(--resources-category-height)] rounded-[22px] px-[var(--resources-all-padding)] font-normal aria-[current=page]:text-white"
          >
            {categoryPage ? '全部' : '全 部'}
          </ButtonLink>
          {categories.map((category, index) => {
            const Icon = categoryIcons[index % categoryIcons.length]
            const active = category.id === categoryPage?.category.id
            return (
              <ButtonLink
                key={category.id}
                variant="ghost"
                href={categoryPath(project.slug, category.slug)}
                className="resource-action h-[var(--resources-category-height)] max-w-full rounded-[22px] px-[var(--resources-category-padding)]! font-normal aria-[current=page]:font-semibold"
                aria-current={active ? 'page' : undefined}
                style={{ color: active ? colors.primary : '#686270', background: active ? colors.active : '#f1eff4' }}
              >
                <Icon aria-hidden className="size-3.5" />
                <span className="truncate">{category.name}</span>
              </ButtonLink>
            )
          })}
        </nav>
        {categoryPage ? (
          <div className="flex flex-col gap-[25px]">
            <Breadcrumb aria-label="当前位置">
              <BreadcrumbList className="gap-2! leading-[22px] text-black/45">
                <BreadcrumbItem>
                  <BreadcrumbLink href={home}>{project.name}</BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator>/</BreadcrumbSeparator>
                <BreadcrumbItem>
                  <BreadcrumbPage className="text-[#292936]">{categoryPage.category.name}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
            <div className="flex flex-wrap items-center justify-between gap-[15px]">
              <div className="flex flex-col gap-[9px]">
                <h1 className="text-[length:var(--resources-category-title-size)] leading-[1.2105263] font-semibold">
                  {categoryPage.category.name}
                </h1>
                <p className="text-black/45">
                  {categoryPage.category.description} · 共 {categoryPage.total} 条
                </p>
              </div>
              <ButtonLink
                href={home}
                variant="ghost"
                className="resource-action h-8 rounded-[12px] px-[15px]! font-normal"
              >
                <ArrowLeftIcon aria-hidden className="size-3.5" />
                返回全部分类
              </ButtonLink>
            </div>
            {cards(categoryPage.items)}
            <CategoryPagination data={categoryPage} />
          </div>
        ) : query ? (
          <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[24px] leading-[1.266667] font-semibold">“{query}”的搜索结果</h2>
              <ButtonLink href={home} variant="ghost" className="h-8 rounded-[12px] font-normal">
                清除搜索
              </ButtonLink>
            </div>
            {cards(sections.flatMap(section => section.items))}
            {sections
              .filter(section => section.total > section.items.length)
              .map(section => (
                <ButtonLink
                  key={section.category.id}
                  variant="ghost"
                  className="h-auto min-h-8 rounded-[12px] py-0 font-normal whitespace-normal"
                  href={categoryPath(project.slug, section.category.slug, { query })}
                >
                  查看{section.category.name}的全部 {section.total} 条结果
                </ButtonLink>
              ))}
          </div>
        ) : (
          <div className="flex flex-col gap-[var(--resources-section-gap)]">
            {sections.map((section, index) => {
              const Icon = categoryIcons[index % categoryIcons.length]
              return (
                <section
                  key={section.category.id}
                  id={`category-${section.category.slug}`}
                  aria-label={section.category.name}
                  className="scroll-mt-[26px]"
                >
                  <div className="mb-5 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="grid size-10 shrink-0 place-items-center rounded-[12px]"
                        style={{
                          color: categoryColors[index % categoryColors.length],
                          background: categoryBackgrounds[index % categoryBackgrounds.length],
                        }}
                      >
                        <Icon aria-hidden className="size-5" />
                      </span>
                      <div className="flex flex-col gap-[3px]">
                        <h2 className="text-[length:var(--resources-section-title-size)] leading-[1.266667] font-semibold">
                          {section.category.name}
                        </h2>
                        <span className="resources-desktop-only text-[12px] text-[#85818d]">
                          {section.category.description}
                        </span>
                      </div>
                    </div>
                    {section.total > section.items.length && (
                      <ButtonLink
                        href={categoryPath(project.slug, section.category.slug)}
                        variant="ghost"
                        className="resource-action h-8 rounded-[12px] px-0! text-[13px] font-normal text-[#777380]"
                      >
                        <span>
                          更多<span className="resources-desktop-only">{` ${section.total} 条`}</span>
                        </span>
                        <ArrowRightIcon aria-hidden className="size-[13px]" />
                      </ButtonLink>
                    )}
                  </div>
                  {cards(section.items)}
                </section>
              )
            })}
            {!sections.length && <NoEntries />}
          </div>
        )}
      </main>
      {selected && (
        <ResourceDialog
          project={project}
          {...selected}
          colors={colors}
          category={categories.find(category => category.id === selected.entry.categoryId)?.name}
          close={() => setSelected(null)}
        />
      )}
    </div>
  )
}
