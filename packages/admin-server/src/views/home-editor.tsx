'use client'

import type { SiteInfo } from '@9z/home-shared/site'
import { footerLink, SiteFooter } from '@9z/home-shared/site-footer'
import type { homeLinks, homeMemberProfile } from '@9z/home-shared'
import { contributionKey, homeSections, type HomeContribution, type HomeLayout } from '@9z/home-shared/home-layout'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@9z/ui-shared/collapsible'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@9z/ui-shared/dialog'
import { EmptyDescription } from '@9z/ui-shared/empty'
import { Item, ItemGroup, ItemContent, ItemActions } from '@9z/ui-shared/item'
import { Separator } from '@9z/ui-shared/separator'
import { SiteBrand, SiteHeader, SiteMemberMenu } from '@9z/ui-shared/site-header'
import { HomeSection } from '@9z/home-shared/home-content'
import Link2 from 'lucide-react/icons/link-2'
import { Tooltip, TooltipContent, TooltipTrigger } from '@9z/ui-shared/tooltip'
import { cn } from 'cn'
import ArrowUp from 'lucide-react/icons/arrow-up'
import CircleAlert from 'lucide-react/icons/circle-alert'
import CloudCheck from 'lucide-react/icons/cloud-check'
import Eye from 'lucide-react/icons/eye'
import Plus from 'lucide-react/icons/plus'
import Puzzle from 'lucide-react/icons/puzzle'
import X from 'lucide-react/icons/x'
import { useState } from 'react'
import { AddGroupChoices, EditableCanvas, icons } from './home-canvas.js'
import { ServiceBlock } from './home-content.js'
import { contentNames, EditContext, tools, useEditor, useHomeEditor } from './home-editor-state.js'

export interface EditorProps {
  site: SiteInfo
  layout: HomeLayout
  links: ReturnType<typeof homeLinks>
  viewer: ReturnType<typeof homeMemberProfile>
  contributions: HomeContribution[]
  savePath: string
  settingsPath: string
}

const canvasFrame =
  'mx-auto grid w-full max-w-[64rem] min-w-0 grid-cols-[1.75rem_minmax(0,1fr)_1.75rem] sm:grid-cols-[2rem_minmax(0,1fr)_2rem]'

function EditorToolbar({ onPreview }: { onPreview: () => void }) {
  const { dirty, invalid, saving, save } = useEditor()
  return (
    <div className={canvasFrame}>
      <div className="col-start-2 @container/bar min-w-0">
        <Item asChild size="sm" className="flex-nowrap gap-0 border-0 p-0 pb-3">
          <header>
            <ItemContent>
              <h2
                id="home-editor-title"
                className="m-0 text-base font-semibold tracking-tight whitespace-nowrap @max-[14rem]/bar:text-sm"
              >
                首页编排
              </h2>
            </ItemContent>
            <ItemActions className="gap-0 @min-[18rem]/bar:gap-1">
              <Tooltip delayDuration={300}>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="预览"
                    disabled={!!invalid}
                    onClick={onPreview}
                    className="hover:bg-transparent max-sm:size-11"
                  >
                    <Eye />
                  </Button>
                </TooltipTrigger>
                <TooltipContent data-ui-theme="control" side="bottom" sideOffset={4}>
                  预览
                </TooltipContent>
              </Tooltip>
              <Separator
                orientation="vertical"
                className="mx-2 data-[orientation=vertical]:h-4 @max-[15.5rem]/bar:hidden"
              />
              <div
                role="status"
                aria-atomic="true"
                className="flex h-8 w-16 items-center justify-end max-sm:h-11 @max-[14rem]/bar:w-11"
              >
                {invalid ? (
                  <Badge variant="ghost" className="gap-1.5 border-0 p-0 font-normal">
                    <CircleAlert className="size-3.5! @max-[14rem]/bar:hidden" />
                    未完成
                  </Badge>
                ) : dirty ? (
                  <>
                    <span className="sr-only">{saving ? '正在保存' : '有未保存的更改'}</span>
                    <Button
                      size="xs"
                      aria-label="保存更改"
                      disabled={saving}
                      className="relative w-full hover:bg-primary disabled:opacity-100 max-sm:before:absolute max-sm:before:inset-x-0 max-sm:before:-inset-y-2.5"
                      onClick={save}
                    >
                      {saving ? '保存中' : '保存'}
                    </Button>
                  </>
                ) : (
                  <Badge variant="ghost" className="gap-1.5 border-0 p-0 font-normal text-muted-foreground">
                    <CloudCheck className="size-4! @max-[14rem]/bar:hidden" />
                    已保存
                  </Badge>
                )}
              </div>
            </ItemActions>
          </header>
        </Item>
        <Separator />
      </div>
    </div>
  )
}

function Choices() {
  const { add, rows, catalog, picker, setPicker, invalid, hasIntroduction } = useEditor()
  const selected = new Set(rows.filter(block => block.kind === 'rsc').map(contributionKey))
  return (
    <Collapsible
      open={picker}
      onOpenChange={setPicker}
      className="col-start-2 flex min-w-0 flex-col gap-3 pt-3"
      onKeyDown={e => {
        if (e.key === 'Escape') setPicker(false)
      }}
    >
      <CollapsibleTrigger asChild>
        <Button disabled={!!invalid} variant="outline" className="h-11 w-full border-dashed">
          {picker ? <X data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
          {picker ? '收起' : '添加内容'}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="min-w-0">
        <div className="grid grid-cols-2 gap-2 @min-[38rem]/page:grid-cols-4">
          {tools.map(tool => {
            const Icon = icons[tool.kind]
            return (
              <Button key={tool.kind} className="h-11" variant="outline" onClick={() => add(tool)}>
                <Icon data-icon="inline-start" />
                {contentNames[tool.kind]}
              </Button>
            )
          })}
          <AddGroupChoices />
          <Button
            variant="outline"
            aria-label="站点介绍"
            disabled={hasIntroduction}
            className="col-span-full h-auto min-h-11 justify-start text-left whitespace-normal disabled:opacity-100"
            onClick={() => add({ kind: 'site-intro' })}
          >
            <Link2 data-icon="inline-start" />
            站点介绍
            <Badge variant="outline" className="ml-auto">
              {hasIntroduction ? '已添加' : '站点设置'}
            </Badge>
          </Button>
          {!catalog.size && (
            <EmptyDescription className="col-span-full py-2 text-center">暂无服务发布的区块</EmptyDescription>
          )}
          {Array.from(catalog, ([key, { title, namespace, id }]) => (
            <Button
              key={key}
              variant="outline"
              aria-label={title}
              disabled={selected.has(key)}
              className="col-span-full h-auto min-h-11 justify-start text-left whitespace-normal disabled:opacity-100"
              onClick={() => add({ kind: 'rsc', namespace, id })}
            >
              <Puzzle data-icon="inline-start" />
              {title}
              <Badge variant="outline" className="ml-auto">
                {selected.has(key) ? '已添加' : '服务区块'}
              </Badge>
            </Button>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

type MastheadProps = Pick<EditorProps, 'links' | 'viewer' | 'site'>
function Masthead({ links, viewer, site, preview = false }: MastheadProps & { preview?: boolean }) {
  return (
    <SiteHeader
      links={links}
      newTab
      className={preview ? undefined : 'col-start-2'}
      account={<SiteMemberMenu {...viewer} label="首页账号" newTab />}
    >
      <SiteBrand title={site.name} />
    </SiteHeader>
  )
}
function Foot({ preview = false }: { preview?: boolean }) {
  const { site, hasIntroduction } = useEditor()
  return (
    <footer className="col-start-2 mt-auto flex min-w-0 flex-col gap-4 pt-9 pb-5">
      <Separator />
      <SiteFooter
        site={site}
        contact={!hasIntroduction}
        newTab
        backToTop={
          <Button
            variant="ghost"
            className={footerLink}
            onClick={e => {
              const root = e.currentTarget.closest(
                preview ? '[data-slot=dialog-content]' : '[aria-labelledby=home-editor-title]',
              )
              root?.querySelector('header')?.scrollIntoView({ block: 'start' })
            }}
          >
            返回顶部
            <ArrowUp className="size-3.5" aria-hidden />
          </Button>
        }
      />
    </footer>
  )
}

function Preview({ links, viewer, site }: MastheadProps) {
  const { payload, visible, info } = useEditor()
  const sections = homeSections(payload.blocks.filter(visible))
  return (
    <DialogContent
      data-ui-theme="control"
      className="flex max-h-[92dvh] min-h-[68dvh] w-[calc(100%-1rem)] max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(72rem,94vw)]"
    >
      <div className="flex min-h-12 items-center gap-3 bg-muted/50 pr-10 pl-5">
        <DialogTitle className="m-0 text-sm">首页预览</DialogTitle>
        <DialogDescription className="sr-only">当前编排的首页内容</DialogDescription>
      </div>
      <Separator />
      <div className="@container/preview flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div
          data-ui-theme="site"
          className="@container/page mx-auto flex min-h-full w-[calc(100%-2.75rem)] max-w-[60rem] flex-col wrap-anywhere bg-background font-home text-foreground antialiased @min-[40rem]/preview:w-[88%]"
        >
          <Masthead links={links} viewer={viewer} site={site} preview />
          <ItemGroup
            aria-label="正文区块"
            className="min-w-0 gap-8 pt-8 @min-[35rem]/page:gap-9 @min-[35rem]/page:pt-12"
          >
            {sections.map((items, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Preview sections are a read-only layout snapshot.
              <li key={index} className="min-w-0">
                {index > 0 && <Separator className="mb-8 @min-[35rem]/page:mb-9" />}
                {items[0].kind === 'rsc' ? (
                  <ServiceBlock block={items[0]} />
                ) : (
                  <HomeSection
                    items={items.filter(item => item.kind !== 'rsc')}
                    first={index === 0}
                    info={info}
                    newTab
                  />
                )}
              </li>
            ))}
          </ItemGroup>
          <Foot preview />
        </div>
      </div>
    </DialogContent>
  )
}

export default function HomeEditor({
  layout,
  site: initialSite,
  links,
  viewer,
  contributions,
  savePath,
  settingsPath,
}: EditorProps) {
  const editor = useHomeEditor(layout, contributions, savePath, initialSite, settingsPath)
  const { site } = editor
  const [preview, setPreview] = useState(false)
  return (
    <EditContext.Provider value={editor}>
      <div className="@container/editor flex min-w-0 flex-1 flex-col">
        <section
          className="mx-auto box-border flex w-full min-w-0 flex-1 flex-col pb-4 pt-1"
          aria-labelledby="home-editor-title"
        >
          <EditorToolbar onPreview={() => setPreview(true)} />
          {editor.error && (
            <Alert variant="destructive" className="mx-auto mt-4 max-w-[60rem]">
              <AlertDescription>{editor.error}</AlertDescription>
            </Alert>
          )}
          <section
            data-ui-theme="site"
            aria-label="首页画布"
            inert={editor.saving}
            className={cn(
              canvasFrame,
              '@container/page gap-y-3 wrap-anywhere font-home antialiased sm:gap-y-5 [&_[data-variant=ghost]:hover]:bg-transparent [&_[data-variant=outline]:hover]:bg-background',
            )}
          >
            <Masthead links={links} viewer={viewer} site={site} />
            {!!editor.rows.length && <EditableCanvas />}
            <Choices />
            <Foot />
          </section>
        </section>
      </div>
      <Dialog open={preview} onOpenChange={setPreview}>
        <Preview links={links} viewer={viewer} site={site} />
      </Dialog>
    </EditContext.Provider>
  )
}
