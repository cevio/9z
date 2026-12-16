'use client'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@9z/ui-shared/alert-dialog'
import { Button } from '@9z/ui-shared/button'
import { FieldError, FieldSet } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { Separator } from '@9z/ui-shared/separator'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@9z/ui-shared/sheet'
import { Spinner } from '@9z/ui-shared/spinner'
import ArrowLeft from 'lucide-react/icons/arrow-left'
import Folder from 'lucide-react/icons/folder'
import Link2 from 'lucide-react/icons/link-2'
import PanelLeft from 'lucide-react/icons/panel-left'
import ScanText from 'lucide-react/icons/scan-text'
import Send from 'lucide-react/icons/send'
import Settings2 from 'lucide-react/icons/settings-2'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { auditInput, pageInput, postInput } from '../protocol/inputs.js'
import { blogPath, resources } from '../protocol/routes.js'
import { positions } from './blog-select.js'
import { EditorFields, initialFields, useTags, type DocumentData, type Fields } from './editor-fields.js'
import { ActionFeedback, RecordActions, Status, Tags, type Management } from './management-actions.js'
import type { EditorHandle } from './markdown-editor.js'

const MarkdownEditor = lazy(() => import('./markdown-editor.js'))
const issues: Record<string, string> = {
  title: '请填写标题。',
  content: '请填写正文，最多 1,000,000 个字符。',
  slug: 'Slug 请用小写字母、数字和分隔用的连字符。',
  categoryId: '请选择分类。',
  summary: '请检查摘要，单页必须填写摘要。',
  coverUrl: '封面地址应为站内路径或完整网址。',
  sortOrder: '请填写有效的排序数字。',
}
type Props = { data: DocumentData; manager: Management; close: () => void; categoryPath: string }
export function Writing({ data, manager, close, categoryPath }: Props) {
  const { item, resource } = data
  const { busy, run, error, fail, report } = manager
  const [fields, setFields] = useState(() => initialFields(data))
  const [text, setText] = useState(item?.content ?? '')
  const [dirty, setDirty] = useState(false)
  const [settings, showSettings] = useState(false)
  const [leaving, leave] = useState(false)
  const tags = useTags()
  const editor = useRef<EditorHandle>(null)
  const pendingTag = !!(tags.draft.name || tags.draft.slug)
  const unsaved = dirty || pendingTag
  const name = resources[resource]
  const published = item?.status === 'published'
  const saveLabel = item ? '保存更改' : '保存草稿'
  function change() {
    setDirty(true)
    fail('')
  }
  function patch(values: Partial<Fields>) {
    setFields(prev => ({ ...prev, ...values }))
    change()
  }
  function save(audit = false) {
    if (busy || leaving || report) return
    if (pendingTag) {
      manager.tagFail('请先添加标签或清空标签输入框。')
      tags.create(true)
      showSettings(true)
      requestAnimationFrame(() => document.getElementById('tag-name')?.focus())
      return
    }
    const { title, slug, summary, sortOrder, position, categoryId, coverUrl } = fields
    const common = { title, content: text }
    const post = { ...common, categoryId, summary: summary.trim() || null, tagIds: fields.tags.map(tag => tag.id) }
    const result =
      resource === 'pages'
        ? pageInput.safeParse({
            ...common,
            slug,
            summary,
            position: position === 'null' ? null : position,
            sortOrder: sortOrder === '' ? NaN : Number(sortOrder),
          })
        : audit
          ? auditInput.safeParse(post)
          : postInput.safeParse({ ...post, slug, coverUrl: coverUrl.trim() || null })
    if (!result.success) {
      const field = String(result.error.issues[0].path[0])
      fail(issues[field] ?? '请核对输入内容。')
      showSettings(field !== 'title' && field !== 'content')
      return
    }
    if (audit) run('audit', result.data)
    else if (item) run('update', { id: item.id, ...result.data })
    else run('create', result.data)
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (!document.querySelector('[role="alertdialog"]')) save()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })
  const saveButton = (
    <Button size="sm" className="max-sm:min-h-10" disabled={!!busy} onClick={() => save()}>
      {busy === resource && <Spinner />}
      {saveLabel}
    </Button>
  )
  return (
    <section id="editor" className="flex min-w-0 flex-1 flex-col gap-4 pb-4 @min-[40rem]/blog:pt-2">
      <div className="flex min-h-9 min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 @max-[32rem]/blog:size-10"
            aria-label={`${name}列表`}
            disabled={!!busy}
            onClick={() => (unsaved ? leave(true) : close())}
          >
            <ArrowLeft />
            <span className="@max-[32rem]/blog:hidden!">{name}列表</span>
          </Button>
          <Separator
            orientation="vertical"
            className="mx-1 @max-[32rem]/blog:hidden! data-[orientation=vertical]:h-4"
          />
          {!unsaved && (
            <span className="@max-[19rem]/blog:hidden">
              {item ? (
                <Status row={item} plain />
              ) : (
                <span className="text-sm font-medium">{resource === 'posts' ? '写文章' : '新建单页'}</span>
              )}
            </span>
          )}
          {unsaved && (
            <span className="text-xs text-muted-foreground @max-[19rem]/blog:sr-only">
              未保存{published && <span className="@max-[45rem]/blog:hidden"> · 保存后将更新公开页面</span>}
            </span>
          )}
        </div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 max-sm:gap-1!">
          <Button
            size="sm"
            variant="outline"
            className="max-sm:min-h-10"
            aria-label={`${name}设置`}
            disabled={!!busy}
            onClick={() => showSettings(true)}
          >
            <Settings2 />
            <span className="@max-[32rem]/blog:hidden!">{name}设置</span>
          </Button>
          {resource === 'posts' && (
            <Button
              size="sm"
              variant="outline"
              className="max-sm:min-h-10"
              aria-label="检查文章"
              disabled={!!busy}
              onClick={() => save(true)}
            >
              <ScanText />
              <span className="@max-[32rem]/blog:hidden!">检查文章</span>
            </Button>
          )}
          {item && !published && !unsaved ? (
            <Button size="sm" disabled={!!busy} onClick={() => run('publish', { id: item.id })}>
              <Send />
              发布
            </Button>
          ) : (
            saveButton
          )}
          {item && (
            <RecordActions manager={manager} row={item} dirty={unsaved} preview={() => editor.current?.preview()} />
          )}
        </div>
      </div>
      {!settings && error && <FieldError>{error}</FieldError>}
      <Suspense fallback={<Spinner className="mx-auto" />}>
        <MarkdownEditor
          ref={editor}
          text={text}
          onChange={value => {
            setText(value)
            change()
          }}
          busy={!!busy}
        >
          <Input
            aria-label="标题"
            value={fields.title}
            maxLength={200}
            disabled={!!busy}
            onChange={event => patch({ title: event.target.value })}
            placeholder={`输入${name}标题`}
            className="h-11 border-0 px-0 py-1 text-xl font-semibold tracking-tight shadow-none focus-visible:ring-0 md:text-2xl!"
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground [&>span]:inline-flex [&>span]:min-w-0 [&>span]:items-center [&>span]:gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0">
            {data.resource === 'posts' ? (
              <span>
                <Folder />
                <span className="truncate">
                  {data.choices.find(c => c.id === fields.categoryId)?.name ?? '未选分类'}
                </span>
              </span>
            ) : (
              <span>
                <PanelLeft />
                {positions[fields.position]}
              </span>
            )}
            {fields.slug && (
              <span className="@max-[31rem]/blog:hidden!">
                <Link2 />
                <span className="truncate">{blogPath(`${resource}/${fields.slug}`)}</span>
              </span>
            )}
            {fields.tags.length > 0 && <Tags tags={fields.tags} limit={4} />}
          </div>
        </MarkdownEditor>
      </Suspense>
      <Sheet open={settings} onOpenChange={showSettings}>
        <SheetContent
          data-ui-theme="control"
          className="w-full gap-5 overflow-y-auto p-5 sm:max-w-md sm:p-6!"
          onOpenAutoFocus={e => e.preventDefault()}
        >
          <SheetHeader className="p-0 pr-7">
            <SheetTitle className="m-0">{name}设置</SheetTitle>
            <SheetDescription className="sr-only">编辑{name}属性</SheetDescription>
          </SheetHeader>
          <Separator />
          {error && <FieldError>{error}</FieldError>}
          <FieldSet className="m-0 min-w-0 border-0 p-0" disabled={!!busy}>
            <EditorFields
              data={data}
              fields={fields}
              patch={patch}
              categoryPath={categoryPath}
              tags={tags}
              manager={manager}
            />
          </FieldSet>
          <div className="mt-auto flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => showSettings(false)}>
              返回正文
            </Button>
            {saveButton}
          </div>
        </SheetContent>
      </Sheet>
      <ActionFeedback
        manager={manager}
        locate={(line, column) => {
          showSettings(false)
          editor.current?.locate(line, column)
        }}
      />
      <AlertDialog open={leaving} onOpenChange={leave}>
        <AlertDialogContent data-ui-theme="control">
          <AlertDialogHeader>
            <AlertDialogTitle>放弃未保存的修改？</AlertDialogTitle>
            <AlertDialogDescription>返回列表后，这次修改不会保留。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>继续编辑</AlertDialogCancel>
            <AlertDialogAction onClick={close}>放弃修改</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
