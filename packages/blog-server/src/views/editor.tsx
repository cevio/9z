'use client'

import { Avatar, AvatarFallback } from '@9z/ui-shared/avatar'
import { Button } from '@9z/ui-shared/button'
import { Card } from '@9z/ui-shared/card'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@9z/ui-shared/collapsible'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@9z/ui-shared/dialog'
import { Field, FieldSet, FieldLabel, FieldError, FieldGroup } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { Separator } from '@9z/ui-shared/separator'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@9z/ui-shared/sheet'
import { Spinner } from '@9z/ui-shared/spinner'
import { Switch } from '@9z/ui-shared/switch'
import { Textarea } from '@9z/ui-shared/textarea'
import Check from 'lucide-react/icons/check'
import ChevronDown from 'lucide-react/icons/chevron-down'
import FileText from 'lucide-react/icons/file-text'
import Laptop from 'lucide-react/icons/laptop'
import MapPin from 'lucide-react/icons/map-pin'
import Reply from 'lucide-react/icons/reply'
import UserRound from 'lucide-react/icons/user-round'
import X from 'lucide-react/icons/x'
import { useState, type FormEvent } from 'react'
import { categoryInput, commentText, friendInput } from '../protocol/inputs.js'
import { resources } from '../protocol/routes.js'
import type { ManagementData } from '../protocol/views.js'
import { ActionFeedback, dateOf, RecordActions, Status, type Management } from './management-actions.js'
import { MarkdownContent } from './markdown.js'
import { Writing } from './writing.js'

type Comment = NonNullable<Extract<ManagementData, { resource: 'comments' }>['item']>
type Catalog = Extract<ManagementData, { resource: 'categories' | 'friend-links' }>
type Props = { manager: Management; close: () => void }

function RecordForm({ data, manager, close }: Props & { data: Catalog }) {
  const { resource, item } = data
  const category = resource === 'categories'
  const { busy, run, error, fail } = manager
  const [dirty, setDirty] = useState(false)
  const title = (item ? '编辑' : category ? '新建' : '添加') + resources[resource]
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const optional = (key: string) => String(form.get(key) ?? '').trim() || null
    const fields = {
      name: form.get('name'),
      sortOrder: Number(form.get('sortOrder')),
      description: optional('description'),
    }
    const result = category
      ? categoryInput.safeParse({ ...fields, slug: form.get('slug') })
      : friendInput.safeParse({
          ...fields,
          url: form.get('url'),
          logoUrl: optional('logoUrl'),
          enabled: form.has('enabled'),
        })
    if (!result.success) {
      const key = result.error.issues[0].path[0]
      return fail(
        key === 'url'
          ? '请输入完整的 http 或 https 网址。'
          : key === 'logoUrl'
            ? 'Logo 地址应为站内路径或完整网址。'
            : key === 'slug'
              ? 'Slug 请用小写字母、数字和分隔用的连字符。'
              : '请核对名称、说明和排序。',
      )
    }
    if (item) run('update', { ...result.data, id: item.id })
    else run('create', result.data)
  }
  return (
    <>
      <DialogHeader className="pr-6 text-left">
        <DialogTitle className="m-0 text-lg">{title}</DialogTitle>
        <DialogDescription className="sr-only">{title}</DialogDescription>
      </DialogHeader>
      <form
        onSubmit={submit}
        onChange={() => {
          setDirty(true)
          fail('')
        }}
      >
        <FieldSet disabled={!!busy} className="m-0 min-w-0 border-0 p-0">
          <FieldGroup className="gap-5">
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_5rem] gap-4">
              <Field>
                <FieldLabel htmlFor="name">{category ? '分类名称' : '站点名称'}</FieldLabel>
                <Input
                  id="name"
                  name="name"
                  defaultValue={item?.name}
                  maxLength={100}
                  required
                  placeholder={category ? '如：开发笔记' : '输入站点名称'}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="sortOrder">排序</FieldLabel>
                <Input
                  type="number"
                  id="sortOrder"
                  name="sortOrder"
                  defaultValue={item?.sortOrder ?? 0}
                  required
                  min={-2147483648}
                  max={2147483647}
                />
              </Field>
            </div>
            {data.resource === 'categories' ? (
              <Field>
                <FieldLabel htmlFor="slug">Slug</FieldLabel>
                <Input
                  id="slug"
                  name="slug"
                  placeholder="development"
                  defaultValue={data.item?.slug}
                  required
                  maxLength={120}
                />
              </Field>
            ) : (
              <>
                <Field>
                  <FieldLabel htmlFor="url">目标网址</FieldLabel>
                  <Input
                    id="url"
                    name="url"
                    placeholder="https://example.com"
                    type="url"
                    required
                    maxLength={2048}
                    defaultValue={data.item?.url}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="logoUrl">Logo 地址（可选）</FieldLabel>
                  <Input
                    id="logoUrl"
                    name="logoUrl"
                    placeholder="https://example.com/icon.png"
                    maxLength={2048}
                    defaultValue={data.item?.logoUrl ?? ''}
                  />
                </Field>
              </>
            )}
            <Field>
              <FieldLabel htmlFor="description">说明（可选）</FieldLabel>
              <Textarea
                id="description"
                name="description"
                rows={3}
                placeholder={category ? '这个分类收录哪些内容？' : '简要介绍这个站点'}
                maxLength={500}
                defaultValue={item?.description ?? ''}
              />
            </Field>
            {data.resource === 'friend-links' && (
              <Field orientation="horizontal">
                <FieldLabel htmlFor="enabled">启用友链</FieldLabel>
                <Switch
                  id="enabled"
                  name="enabled"
                  defaultChecked={data.item?.enabled ?? true}
                  onCheckedChange={() => setDirty(true)}
                />
              </Field>
            )}
            {error && <FieldError>{error}</FieldError>}
            <Separator />
            <div className="flex items-center justify-end gap-2">
              {item && (
                <div className="mr-auto">
                  <RecordActions row={item} manager={manager} dirty={dirty} />
                </div>
              )}
              <Button variant="outline" size="sm" onClick={close}>
                取消
              </Button>
              <Button type="submit" size="sm">
                {busy && <Spinner />}
                {item ? '保存更改' : title}
              </Button>
            </div>
          </FieldGroup>
        </FieldSet>
      </form>
    </>
  )
}

function CommentForm({ item, manager }: { item: Comment; manager: Management }) {
  const { run, busy, error, fail } = manager
  const [text, setText] = useState(item.replyContent ?? '')
  const dirty = text !== (item.replyContent ?? '')
  const key = { id: item.id }
  function submit(event: FormEvent) {
    event.preventDefault()
    const reply = commentText.safeParse(text)
    if (!reply.success) return fail('请填写回复内容。')
    run('reply', { ...key, replyContent: reply.data })
  }
  return (
    <>
      <SheetHeader className="p-0 pr-6">
        <SheetTitle className="m-0 text-lg">审核评论</SheetTitle>
        <SheetDescription className="sr-only">查看评论、审核和回复</SheetDescription>
      </SheetHeader>
      <Separator />
      <div className="flex flex-wrap items-center gap-2">
        <Avatar size="lg">
          <AvatarFallback>
            <UserRound className="size-5" />
          </AvatarFallback>
        </Avatar>
        <div className="mr-auto flex flex-col gap-1">
          <strong className="text-sm">用户 {item.userId.slice(0, 6)}</strong>
          <span className="text-xs text-muted-foreground">{dateOf(item.createdAt, true)}</span>
        </div>
        <Status row={item} />
        <RecordActions manager={manager} row={item} dirty={dirty} />
      </div>
      <div className="lines-markdown min-w-0 text-[15px] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
        <MarkdownContent>{item.content}</MarkdownContent>
      </div>
      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1 [&_svg]:size-3.5">
        <span>
          <FileText />
          文章 {item.postId.slice(0, 8)}
        </span>
        {item.ipLocation && (
          <span>
            <MapPin />
            {item.ipLocation}
          </span>
        )}
        {item.clientLabel && (
          <span>
            <Laptop />
            {item.clientLabel}
          </span>
        )}
      </div>
      <Collapsible>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2 text-xs text-muted-foreground data-[state=open]:[&>svg]:rotate-180"
            >
              提交详情
              <ChevronDown />
            </Button>
          </CollapsibleTrigger>
          <div className="flex gap-2">
            {item.status !== 'rejected' && (
              <Button size="sm" disabled={dirty || !!busy} variant="outline" onClick={() => run('reject', key)}>
                <X />
                拒绝
              </Button>
            )}
            {item.status !== 'approved' && (
              <Button size="sm" disabled={dirty || !!busy} onClick={() => run('approve', key)}>
                <Check />
                通过
              </Button>
            )}
          </div>
        </div>
        <CollapsibleContent>
          <Card className="mt-3 gap-0 bg-muted/30 p-4 shadow-none">
            <div className="grid grid-cols-[auto_1fr] gap-2 text-xs wrap-anywhere">
              <span>评论 ID</span>
              <span>{item.id}</span>
              <span>文章 ID</span>
              <span>{item.postId}</span>
              <span>作者 ID</span>
              <span>{item.userId}</span>
              <span>IP</span>
              <span>{item.ipAddress ?? '—'}</span>
              <span>User-Agent</span>
              <span>{item.userAgent ?? '—'}</span>
              <span>更新于</span>
              <span>{dateOf(item.updatedAt, true)}</span>
            </div>
          </Card>
        </CollapsibleContent>
      </Collapsible>
      <Separator />
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <Field>
          <div className="flex flex-wrap justify-between gap-2">
            <FieldLabel htmlFor="replyContent">站长回复</FieldLabel>
            {item.repliedAt && (
              <span className="text-xs text-muted-foreground">回复于 {dateOf(item.repliedAt, true)}</span>
            )}
          </div>
          <Textarea
            id="replyContent"
            value={text}
            onChange={e => {
              setText(e.target.value)
              fail('')
            }}
            disabled={!!busy}
            required
            maxLength={2000}
            placeholder="写下回复…"
            className="min-h-32! resize-y leading-6"
          />
        </Field>
        {error && <FieldError>{error}</FieldError>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-xs text-muted-foreground">{text.length} / 2000</span>
          {item.replyContent && (
            <Button
              variant="ghost"
              size="sm"
              disabled={dirty || !!busy}
              onClick={() => run('reply', { ...key, replyContent: null })}
            >
              清除回复
            </Button>
          )}
          <Button
            size="sm"
            variant={dirty ? 'default' : 'outline'}
            type="submit"
            disabled={!!busy || !dirty || !text.trim()}
          >
            <Reply />
            保存回复
          </Button>
        </div>
      </form>
    </>
  )
}

export function Editor({
  content,
  manager,
  close,
  categoryPath,
}: Props & { content: ManagementData; categoryPath: string }) {
  if (content.resource === 'posts' || content.resource === 'pages')
    return <Writing data={content} manager={manager} close={close} categoryPath={categoryPath} />
  function onOpenChange(open: boolean) {
    if (!open && !manager.busy) close()
  }
  if (content.resource === 'comments')
    return (
      <Sheet open onOpenChange={onOpenChange}>
        <SheetContent
          data-ui-theme="control"
          className="w-full gap-5 overflow-y-auto p-5 wrap-anywhere sm:max-w-xl! sm:p-6!"
          onOpenAutoFocus={event => event.preventDefault()}
        >
          {content.item && <CommentForm item={content.item} manager={manager} />}
          <ActionFeedback manager={manager} />
        </SheetContent>
      </Sheet>
    )
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        data-ui-theme="control"
        className="max-h-[90dvh] min-w-0 gap-5 overflow-y-auto wrap-anywhere sm:max-w-[28rem]!"
        onOpenAutoFocus={event => event.preventDefault()}
      >
        <RecordForm data={content} manager={manager} close={close} />
        <ActionFeedback manager={manager} />
      </DialogContent>
    </Dialog>
  )
}
