'use client'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuTrigger,
} from '@9z/ui-shared/dropdown-menu'
import { Field, FieldError, FieldGroup, FieldLabel, FieldTitle } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { Separator } from '@9z/ui-shared/separator'
import { Spinner } from '@9z/ui-shared/spinner'
import { Textarea } from '@9z/ui-shared/textarea'
import Plus from 'lucide-react/icons/plus'
import X from 'lucide-react/icons/x'
import { useState, type FormEvent } from 'react'
import { postTagLimit, tagInput } from '../protocol/inputs.js'
import type { ManagementData } from '../protocol/views.js'
import { BlogSelect, categoryOptions, positions } from './blog-select.js'
import { dateOf, type Management } from './management-actions.js'

export type DocumentData = Extract<ManagementData, { resource: 'posts' | 'pages' }>
type Labels = Extract<DocumentData, { resource: 'posts' }>['labels']
export function initialFields(data: DocumentData) {
  const { item } = data
  return {
    title: item?.title ?? '',
    slug: item?.slug ?? '',
    summary: item?.summary ?? '',
    categoryId: data.resource === 'posts' ? (data.item?.categoryId ?? '') : '',
    coverUrl: data.resource === 'posts' ? (data.item?.coverUrl ?? '') : '',
    tags: data.resource === 'posts' ? (data.item?.tags.map(({ id, name }) => ({ id, name })) ?? []) : [],
    position: data.resource === 'pages' ? (data.item?.position ?? ('null' as const)) : ('null' as const),
    sortOrder: String(data.resource === 'pages' ? (data.item?.sortOrder ?? 0) : 0),
  }
}
export type Fields = ReturnType<typeof initialFields>
type Patch = (fields: Partial<Fields>) => void
const emptyTag = { name: '', slug: '' }
export function useTags() {
  const [added, setAdded] = useState<Labels>([])
  const [draft, setDraft] = useState(emptyTag)
  const [creating, create] = useState(false)
  return { added, setAdded, draft, setDraft, creating, create }
}
type TagState = ReturnType<typeof useTags>
function PostTags({
  labels,
  selected,
  patch,
  tags,
  manager,
}: {
  labels: Labels
  selected: Labels
  patch: Patch
  tags: TagState
  manager: Management
}) {
  const { added, setAdded, draft, setDraft, creating, create } = tags
  const { busy, tagError, tagFail } = manager
  const options = [...added, ...labels]
  const checked = new Set(selected.map(t => t.id))
  function toggle(tag: Labels[number]) {
    tagFail('')
    if (checked.has(tag.id)) patch({ tags: selected.filter(t => t.id !== tag.id) })
    else if (selected.length < postTagLimit) patch({ tags: [...selected, tag] })
    else tagFail(`每篇文章最多选择 ${postTagLimit} 个标签，请先取消一个。`)
  }
  async function add(event: FormEvent) {
    event.preventDefault()
    const input = tagInput.safeParse(draft)
    if (!input.success) return tagFail('请填写标签名称，Slug 仅支持小写字母、数字和分隔用的连字符。')
    if (selected.length >= postTagLimit) return tagFail(`每篇文章最多选择 ${postTagLimit} 个标签，请先取消一个。`)
    const id = await manager.run('create', input.data, 'tags')
    if (!id) return
    const tag = { id, name: input.data.name }
    setAdded([tag, ...added])
    toggle(tag)
    setDraft(emptyTag)
  }
  return (
    <Field aria-label="标签">
      <div className="flex items-center justify-between">
        <FieldTitle>标签</FieldTitle>
        <span className="text-xs text-muted-foreground">
          {selected.length} / {postTagLimit}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {selected.map(tag => (
          <Button
            size="xs"
            key={tag.id}
            variant="secondary"
            className="max-w-full max-sm:min-h-9"
            aria-label={`移除标签 ${tag.name}`}
            onClick={() => toggle(tag)}
          >
            <span className="max-w-44 truncate">{tag.name}</span>
            <X />
          </Button>
        ))}
        {options.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="xs" className="max-sm:min-h-9">
                <Plus />
                选择标签
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent data-ui-theme="control" align="start" className="max-h-60 w-52">
              {options.map(tag => (
                <DropdownMenuCheckboxItem
                  key={tag.id}
                  checked={checked.has(tag.id)}
                  onSelect={e => e.preventDefault()}
                  onCheckedChange={() => toggle(tag)}
                  className="break-all"
                >
                  {tag.name}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          variant="ghost"
          size="xs"
          className="text-muted-foreground max-sm:min-h-9"
          onClick={() => create(!creating)}
        >
          {creating ? '收起' : '新建标签'}
        </Button>
      </div>
      {creating && (
        <form className="flex flex-col gap-2" onSubmit={add}>
          <Input
            id="tag-name"
            aria-label="标签名称"
            value={draft.name}
            aria-invalid={!!tagError}
            maxLength={100}
            onChange={e => {
              tagFail('')
              setDraft({ ...draft, name: e.target.value })
            }}
            placeholder="标签名称"
          />
          <div className="flex items-center gap-2">
            <Input
              aria-label="标签 Slug"
              value={draft.slug}
              aria-invalid={!!tagError}
              maxLength={120}
              onChange={e => {
                tagFail('')
                setDraft({ ...draft, slug: e.target.value })
              }}
              placeholder="标签 Slug"
            />
            <Button size="sm" type="submit">
              {busy === 'tags' && <Spinner />}添加标签
            </Button>
          </div>
        </form>
      )}
      {tagError && <FieldError>{tagError}</FieldError>}
    </Field>
  )
}

export function EditorFields({
  data,
  fields,
  patch,
  categoryPath,
  tags,
  manager,
}: {
  data: DocumentData
  fields: Fields
  patch: Patch
  categoryPath: string
  tags: TagState
  manager: Management
}) {
  const { item } = data
  return (
    <FieldGroup className="min-w-0 gap-5">
      <Field>
        <FieldLabel htmlFor="slug">Slug</FieldLabel>
        <Input
          id="slug"
          value={fields.slug}
          maxLength={200}
          onChange={e => patch({ slug: e.target.value })}
          placeholder="url-slug"
        />
      </Field>
      {data.resource === 'posts' ? (
        <>
          <Field>
            <FieldLabel htmlFor="category">分类</FieldLabel>
            {data.choices.length ? (
              <BlogSelect
                required
                id="category"
                className="w-full"
                value={fields.categoryId}
                options={categoryOptions(data.choices)}
                emptyLabel="选择分类"
                onValueChange={categoryId => patch({ categoryId })}
              />
            ) : (
              <ButtonLink href={categoryPath} target="_blank" rel="noopener" variant="outline" size="sm">
                先创建分类
              </ButtonLink>
            )}
          </Field>
          <PostTags labels={data.labels} selected={fields.tags} patch={patch} tags={tags} manager={manager} />
        </>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-4">
          <Field>
            <FieldLabel htmlFor="position">展示位置</FieldLabel>
            <BlogSelect
              id="position"
              className="w-full"
              value={fields.position}
              options={positions}
              onValueChange={position => patch({ position: position as Fields['position'] })}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sortOrder">排序</FieldLabel>
            <Input
              id="sortOrder"
              type="number"
              value={fields.sortOrder}
              onChange={e => patch({ sortOrder: e.target.value })}
            />
          </Field>
        </div>
      )}
      <Field>
        <FieldLabel htmlFor="summary">{data.resource === 'posts' ? '摘要（可选）' : '摘要'}</FieldLabel>
        <Textarea
          id="summary"
          value={fields.summary}
          maxLength={500}
          onChange={e => patch({ summary: e.target.value })}
          placeholder={data.resource === 'posts' ? '用几句话介绍这篇文章' : '简介将显示在单页列表中'}
        />
      </Field>
      {data.resource === 'posts' && (
        <Field>
          <FieldLabel htmlFor="coverUrl">封面地址（可选）</FieldLabel>
          <Input
            id="coverUrl"
            value={fields.coverUrl}
            onChange={e => patch({ coverUrl: e.target.value })}
            maxLength={2048}
            placeholder="https:// 或站内路径"
          />
        </Field>
      )}
      {item && (
        <>
          <Separator />
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-xs text-muted-foreground tabular-nums">
            <span>更新于</span>
            <span className="text-right">{dateOf(item.updatedAt, true)}</span>
            {item.publishedAt && (
              <>
                <span>发布于</span>
                <span className="text-right">{dateOf(item.publishedAt, true)}</span>
              </>
            )}
          </div>
        </>
      )}
    </FieldGroup>
  )
}
