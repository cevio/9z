'use client'

import type { homeLinks } from '@9z/home-shared'
import {
  contributionKey,
  type HomeBlock,
  type HomeContribution,
  type HomeLayout,
  savedHomeSchema,
} from '@9z/home-shared/home-layout'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Empty, EmptyDescription } from '@9z/ui-shared/empty'
import { Separator } from '@9z/ui-shared/separator'
import { Sheet, SheetContent, SheetTitle } from '@9z/ui-shared/sheet'
import ArrowDown from 'lucide-react/icons/arrow-down'
import ArrowRight from 'lucide-react/icons/arrow-right'
import ArrowUp from 'lucide-react/icons/arrow-up'
import ExternalLink from 'lucide-react/icons/external-link'
import Eye from 'lucide-react/icons/eye'
import GripVertical from 'lucide-react/icons/grip-vertical'
import Heading2 from 'lucide-react/icons/heading-2'
import ImageIcon from 'lucide-react/icons/image'
import Link2 from 'lucide-react/icons/link-2'
import Pilcrow from 'lucide-react/icons/pilcrow'
import Plus from 'lucide-react/icons/plus'
import Puzzle from 'lucide-react/icons/puzzle'
import SquarePen from 'lucide-react/icons/square-pen'
import Trash2 from 'lucide-react/icons/trash-2'
import { useEffect, useRef, useState } from 'react'
import { contentNames, type EditableContent, HomeBlockForm } from './home-block-form.js'

export interface EditorProps {
  layout: HomeLayout
  links: ReturnType<typeof homeLinks>
  contributions: HomeContribution[]
  savePath: string
}

const tools = [
  [Heading2, { kind: 'heading', text: '' }],
  [Pilcrow, { kind: 'paragraph', text: '' }],
  [ImageIcon, { kind: 'image', src: '', alt: '' }],
  [Link2, { kind: 'link', text: '', href: '' }],
] as const
type Panel = 'add' | { content: EditableContent; index?: number }
const toolClass = 'cursor-pointer max-sm:size-11'
const outline = 'rounded-lg border border-solid border-border'

function BlockView({ block, source, preview }: { block: HomeBlock; source?: HomeContribution; preview: boolean }) {
  switch (block.kind) {
    case 'heading':
      return (
        <h3 className="m-0 text-home-heading-sm/tight font-semibold tracking-tight text-balance sm:text-home-heading/tight">
          {block.text}
        </h3>
      )
    case 'paragraph':
      return (
        <p className="m-0 text-home-copy-sm leading-[1.8] whitespace-pre-wrap text-pretty text-muted-foreground md:text-base">
          {block.text}
        </p>
      )
    case 'image':
      return <img className="block h-auto max-w-full rounded-lg" src={block.src} alt={block.alt} />
    case 'link':
      return preview ? (
        <ButtonLink
          variant="ghost"
          className="-ml-2.5 box-border h-auto min-h-11 max-w-full justify-start text-left whitespace-normal"
          href={block.href}
          target="_blank"
          rel="noreferrer"
        >
          {block.text}
          <ArrowRight aria-hidden="true" data-icon="inline-end" />
        </ButtonLink>
      ) : (
        <div className="flex flex-col gap-1">
          <span className="font-medium underline underline-offset-4">{block.text}</span>
          <span className="text-xs text-muted-foreground">{block.href}</span>
        </div>
      )
    case 'rsc':
      return (
        <div className="flex items-center gap-3 rounded-lg bg-muted px-4 py-5">
          <Puzzle aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
          <div className="flex flex-col gap-1">
            <strong className="font-medium">{source?.title ?? block.id}</strong>
            <span className="text-xs text-muted-foreground">
              {block.namespace} · {source ? 'RSC · 由服务提供' : '已撤回，首页不展示'}
            </span>
          </div>
        </div>
      )
  }
}

export default function HomeEditor({ layout, links, contributions, savePath }: EditorProps) {
  const nextKey = useRef(layout.blocks.length)
  const [draft, setDraft] = useState(() => ({
    ...layout,
    blocks: layout.blocks.map((block, key) => ({ key, block })),
  }))
  const [panel, setPanel] = useState<Panel>()
  const [preview, setPreview] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [drag, setDrag] = useState<number>()
  const [over, setOver] = useState<number>()
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const { blocks } = draft
  const [siteName, ...suffix] = draft.title.split('.')
  const catalog = new Map(contributions.map(entry => [contributionKey(entry), entry]))
  const selected = new Set(blocks.flatMap(({ block }) => (block.kind === 'rsc' ? [contributionKey(block)] : [])))
  const close = () => setPanel(undefined)

  function change(values: Partial<Omit<typeof draft, 'revision'>>) {
    setDraft({ ...draft, ...values })
    setDirty(true)
    setError('')
    close()
  }
  function apply(content: EditableContent | HomeBlock, index?: number) {
    if (content.kind === 'title' || content.kind === 'footer') {
      change({ [content.kind]: content.text })
    } else {
      const edited = [...blocks]
      if (index === undefined) edited.push({ key: nextKey.current++, block: content })
      else edited[index] = { key: edited[index].key, block: content }
      change({ blocks: edited })
    }
  }
  function move(from: number, to: number) {
    if (from === to) return
    const edited = [...blocks]
    const [block] = edited.splice(from, 1)
    edited.splice(to, 0, block)
    change({ blocks: edited })
  }
  function endDrag() {
    setDrag(undefined)
    setOver(undefined)
  }
  async function save() {
    const request = new AbortController()
    pending.current = request
    setSaving(true)
    setError('')
    try {
      const response = await fetch(savePath, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, blocks: blocks.map(item => item.block) }),
        signal: request.signal,
      })
      if (!response.ok) {
        if (response.status === 413) setError('内容过长，请精简后再保存。')
        else if ([400, 401, 403, 409].includes(response.status)) setError((await response.json()).error)
        else setError('保存失败，请稍后重试。')
        return
      }
      const { revision } = savedHomeSchema.parse(await response.json())
      setDraft({ ...draft, revision })
      setDirty(false)
    } catch {
      if (!request.signal.aborted) setError('未能确认保存结果，请检查网络后刷新页面。')
    } finally {
      pending.current = null
      setSaving(false)
    }
  }
  function edit(content: EditableContent, index?: number) {
    const label = `编辑${contentNames[content.kind]}`
    return (
      <Button
        variant="ghost"
        size="icon"
        className={toolClass}
        aria-label={label}
        title={label}
        disabled={saving}
        onClick={() => setPanel({ content, index })}
      >
        <SquarePen aria-hidden="true" />
      </Button>
    )
  }
  const addButton = (
    <Button
      variant="outline"
      className="cursor-pointer self-center max-sm:min-h-11"
      disabled={saving}
      onClick={() => setPanel('add')}
    >
      <Plus aria-hidden="true" />
      添加内容
    </Button>
  )
  return (
    <section className="flex min-w-0 flex-col gap-5 pb-10" aria-labelledby="home-editor-title">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="home-editor-title" className="m-0 text-xl font-semibold tracking-tight">
            首页编排
          </h2>
          <span role="status" className="text-xs text-muted-foreground">
            {saving ? '正在保存' : dirty ? '未保存' : draft.revision ? '已保存' : ''}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ButtonLink href="/" target="_blank" rel="noopener" variant="ghost" className="gap-2 max-sm:min-h-11">
            查看首页
            <ExternalLink aria-hidden="true" />
          </ButtonLink>
          <Button variant="outline" className="cursor-pointer max-sm:min-h-11" onClick={() => setPreview(!preview)}>
            <Eye aria-hidden="true" />
            {preview ? '返回编辑' : '预览'}
          </Button>
          <Button disabled={!dirty || saving} className="cursor-pointer max-sm:min-h-11" onClick={save}>
            保存更改
          </Button>
        </div>
      </header>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className={`${outline} bg-muted/40 max-sm:p-2 sm:p-6`}>
        <div
          data-ui-theme="site"
          className={`${outline} mx-auto flex max-w-[65rem] flex-col gap-6 bg-background font-home text-foreground antialiased
            wrap-anywhere max-sm:px-3 max-sm:py-5 sm:px-8 sm:py-7`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 text-site-name/none font-bold tracking-[-0.055em]">
                {siteName}
                <span className="text-site-mark empty:after:content-['.']">{suffix.length ? '.' : null}</span>
                {suffix.join('.')}
              </span>
              {!preview && edit({ kind: 'title', text: draft.title })}
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-x-8 gap-y-1 text-sm font-medium lg:gap-x-10">
              <span className="relative flex min-h-11 items-center">
                首页
                <span
                  aria-hidden="true"
                  className="absolute bottom-px left-1/2 h-[3px] w-4 -translate-x-1/2 rounded-lg bg-site-current"
                />
              </span>
              {links.map(({ title, key }) => (
                <span key={key}>{title}</span>
              ))}
            </div>
          </div>
          {blocks.length > 0 && (
            <ol
              className={`m-0 flex list-none flex-col p-0 ${preview ? 'gap-3 sm:gap-5' : 'gap-6'}`}
              aria-label="正文区块"
            >
              {blocks.map(({ block, key }, index) => {
                const source = block.kind === 'rsc' ? catalog.get(contributionKey(block)) : undefined
                const name = block.kind === 'rsc' ? (source?.title ?? block.id) : contentNames[block.kind]
                if (preview && block.kind === 'rsc' && !source) return null
                return (
                  <li
                    key={key}
                    className={
                      preview
                        ? block.kind === 'heading' || block.kind === 'rsc'
                          ? 'not-first:mt-7 lg:not-first:mt-9'
                          : ''
                        : `${outline} flex flex-col gap-3 bg-surface p-3 ${over === index ? 'ring-2 ring-ring' : ''}`
                    }
                    onDragOver={e => {
                      if (drag !== undefined) {
                        e.preventDefault()
                        setOver(index)
                      }
                    }}
                    onDrop={e => {
                      if (drag === undefined) return
                      e.preventDefault()
                      move(drag, index)
                      endDrag()
                    }}
                  >
                    {!preview && (
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <div className="flex min-w-0 items-center gap-1 text-muted-foreground">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="cursor-grab active:cursor-grabbing max-sm:size-11"
                            aria-label={`拖动${name}`}
                            title="拖动排序"
                            draggable={!saving}
                            disabled={saving}
                            onDragStart={event => {
                              event.dataTransfer.effectAllowed = 'move'
                              event.dataTransfer.setData('text/plain', String(index))
                              setDrag(index)
                            }}
                            onDragEnd={endDrag}
                          >
                            <GripVertical aria-hidden="true" />
                          </Button>
                          <span className="text-xs">{block.kind === 'rsc' ? '服务区块' : name}</span>
                        </div>
                        <div className="flex flex-wrap items-center">
                          <Button
                            variant="ghost"
                            size="icon"
                            className={toolClass}
                            aria-label={`上移${name}`}
                            title="上移"
                            disabled={saving || index === 0}
                            onClick={() => move(index, index - 1)}
                          >
                            <ArrowUp aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className={toolClass}
                            aria-label={`下移${name}`}
                            title="下移"
                            disabled={saving || index === blocks.length - 1}
                            onClick={() => move(index, index + 1)}
                          >
                            <ArrowDown aria-hidden="true" />
                          </Button>
                          {block.kind !== 'rsc' && edit(block, index)}
                          <Button
                            variant="ghost"
                            size="icon"
                            className={toolClass}
                            aria-label={`移除${name}`}
                            title="移除"
                            disabled={saving}
                            onClick={() => change({ blocks: blocks.filter((_, i) => i !== index) })}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    )}
                    <BlockView block={block} source={source} preview={preview} />
                  </li>
                )
              })}
            </ol>
          )}
          {!preview &&
            (blocks.length ? (
              addButton
            ) : (
              <Empty className="min-h-60 border border-dashed border-border">
                <EmptyDescription>还没有正文内容</EmptyDescription>
                {addButton}
              </Empty>
            ))}
          <Separator />
          <div className="flex min-w-0 items-center justify-between gap-2 text-sm">
            <span className="whitespace-pre-wrap text-muted-foreground">{draft.footer || (!preview && '页脚')}</span>
            {preview ? (
              <ButtonLink href="#home-editor-title" variant="ghost" className="-mr-2.5 box-border min-h-11">
                返回顶部
                <ArrowUp aria-hidden="true" data-icon="inline-end" />
              </ButtonLink>
            ) : (
              edit({ kind: 'footer', text: draft.footer })
            )}
          </div>
        </div>
      </div>
      <Sheet
        open={!!panel}
        onOpenChange={open => {
          if (!open) close()
        }}
      >
        <SheetContent data-ui-theme="control" closeLabel="关闭" className="w-full gap-6 overflow-y-auto p-6">
          <SheetTitle className="m-0 pr-10 text-lg font-semibold">
            {panel && panel !== 'add'
              ? (panel.index === undefined && panel.content.kind !== 'title' && panel.content.kind !== 'footer'
                  ? '添加'
                  : '编辑') + contentNames[panel.content.kind]
              : '添加内容'}
          </SheetTitle>
          {panel === 'add' ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                {tools.map(([Icon, content]) => (
                  <Button
                    variant="outline"
                    key={content.kind}
                    className="h-12 cursor-pointer"
                    onClick={() => setPanel({ content })}
                  >
                    <Icon aria-hidden="true" />
                    {contentNames[content.kind]}
                  </Button>
                ))}
              </div>
              <Separator />
              <div className="flex flex-col gap-3">
                <h3 className="m-0 text-sm font-semibold">服务区块</h3>
                {contributions.length === 0 ? (
                  <EmptyDescription>暂无服务发布的区块</EmptyDescription>
                ) : (
                  contributions.map(ref => {
                    const key = contributionKey(ref)
                    return (
                      <Button
                        key={key}
                        aria-label={ref.title}
                        disabled={selected.has(key)}
                        className="h-auto min-h-11 cursor-pointer justify-start whitespace-normal text-left wrap-anywhere"
                        variant="outline"
                        onClick={() => apply({ kind: 'rsc', namespace: ref.namespace, id: ref.id })}
                      >
                        <Puzzle aria-hidden="true" />
                        <span>{ref.title}</span>
                        <span className="ml-auto text-xs text-muted-foreground">
                          {selected.has(key) ? '已添加' : ref.namespace}
                        </span>
                      </Button>
                    )
                  })
                )}
              </div>
            </>
          ) : (
            panel && (
              <HomeBlockForm initial={panel.content} apply={content => apply(content, panel.index)} cancel={close} />
            )
          )}
        </SheetContent>
      </Sheet>
    </section>
  )
}
