'use client'
import { useState } from 'react'
import { Button } from '@9z/ui-shared/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@9z/ui-shared/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@9z/ui-shared/input-group'
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@9z/ui-shared/item'
import { Spinner } from '@9z/ui-shared/spinner'
import { Badge } from '@9z/ui-shared/badge'
import Plus from 'lucide-react/icons/plus'
import Trash2 from 'lucide-react/icons/trash-2'
import Tags from 'lucide-react/icons/tags'
import X from 'lucide-react/icons/x'
import Link2 from 'lucide-react/icons/link-2'
import Film from 'lucide-react/icons/film'
import Photo from 'lucide-react/icons/image'
import type { MediaFile, TagInfo } from '../protocol/views.js'
import { viewPath } from '../protocol/routes.js'
import { video, normalizeTag, normalizedNames, maxTags, maxTagInput, maxTagLength } from '../protocol/media.js'
import {
  Confirm,
  DownloadFile,
  FileActions,
  Modal,
  Specs,
  VisibilityLabel,
  bytes,
  date,
  type Decision,
} from './controls.js'
import { message } from './request.js'
import { useMediaSession } from './session.js'

function EditTags({
  file,
  tags,
  close,
  saved,
}: {
  file: MediaFile
  tags: TagInfo[]
  close: () => void
  saved: (tags: TagInfo[]) => void
}) {
  const { request } = useMediaSession()
  const [names, change] = useState(file.tags.map(t => t.name))
  const [input, type] = useState('')
  const [error, fail] = useState('')
  const [saving, wait] = useState(false)
  function merge(text: string) {
    const parts = text.split(/[,，\n]/u).filter(part => part.trim())
    const unique = normalizedNames([...names, ...parts])
    if (!unique) {
      fail(`标签应为 1 至 ${maxTagLength} 个字符`)
      return
    }
    if (unique.size > maxTags) {
      fail(`每个文件最多 ${maxTags} 个标签`)
      return
    }
    return [...unique.values()]
  }
  function add(text: string) {
    const all = merge(text)
    if (!all) return
    change(all)
    type('')
    fail('')
  }
  async function save() {
    const all = merge(input)
    if (!all) return
    wait(true)
    try {
      const result = await request<TagInfo[]>('items/tags', { id: file.id, names: all })
      saved(result)
    } catch (error) {
      fail(message(error))
      wait(false)
    }
  }
  const selected = new Set(names.map(name => name.toLowerCase()))
  const keyword = normalizeTag(input).toLowerCase()
  return (
    <Modal
      title="编辑标签"
      close={() => {
        if (!saving) close()
      }}
    >
      <FieldGroup>
        <Field data-invalid={!!error} data-disabled={saving}>
          <FieldLabel htmlFor="media-tags">输入标签</FieldLabel>
          {names.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {names.map(name => (
                <Button
                  key={name}
                  className="max-w-full"
                  size="sm"
                  variant="secondary"
                  disabled={saving}
                  onClick={() => {
                    change(names.filter(s => s !== name))
                    fail('')
                  }}
                  aria-label={`移除 ${name}`}
                >
                  <span className="truncate">{name}</span>
                  <X data-icon="inline-end" />
                </Button>
              ))}
            </div>
          )}
          <InputGroup>
            <InputGroupInput
              id="media-tags"
              aria-invalid={!!error}
              aria-describedby={error ? 'media-tags-error media-tags-hint' : 'media-tags-hint'}
              value={input}
              maxLength={maxTagInput}
              disabled={saving}
              placeholder="用逗号分隔，按回车添加"
              onChange={e => {
                type(e.target.value)
                fail('')
              }}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  add(input)
                }
              }}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton variant="default" disabled={saving} onClick={save}>
                {saving && <Spinner data-icon="inline-start" />}
                保存
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          <FieldError id="media-tags-error">{error}</FieldError>
          <FieldDescription id="media-tags-hint">
            每项最多 {maxTags} 个标签，每个标签不超过 {maxTagLength} 个字符。清空后保存可移除全部标签。
          </FieldDescription>
        </Field>
      </FieldGroup>
      <div className="flex max-h-44 flex-wrap gap-2 overflow-auto empty:hidden">
        {tags
          .filter(t => !selected.has(t.name.toLowerCase()) && t.name.toLowerCase().includes(keyword))
          .map(t => (
            <Button
              key={t.id}
              variant="outline"
              size="sm"
              className="max-w-full"
              disabled={saving}
              onClick={() => add(t.name)}
            >
              <Plus data-icon="inline-start" />
              <span className="truncate">{t.name}</span>
            </Button>
          ))}
      </div>
    </Modal>
  )
}
export function Share({ shareId, close }: { shareId: string; close: () => void }) {
  return (
    <Modal
      title="公开外链"
      description="拿到链接的人可免登录加载这个文件。改回私密、删除或撤销授权后，此链接将永久失效。"
      close={close}
    >
      <FileActions shareId={shareId} copyLabel="复制外链" />
    </Modal>
  )
}
export function Details({
  file,
  tags,
  info,
  close,
  update,
  removed,
  refreshTags,
  share,
}: {
  file: MediaFile
  tags: TagInfo[]
  info: boolean
  close: () => void
  update: (file: MediaFile) => void
  removed: (cleaned: boolean) => void
  refreshTags: () => void
  share: (id?: string) => void
}) {
  const { request } = useMediaSession()
  const [decision, ask] = useState<Decision>()
  const [editing, edit] = useState(false)
  const open = !!file.shareId
  function visibility() {
    ask({
      title: open ? '改回私密？' : video(file.mediaType) ? '公开视频？' : '公开图片？',
      accept: open ? '确认改为私密' : '确认公开',
      danger: open,
      text: open
        ? '文件将从首页撤下，原外链永久失效。已保存的副本无法收回。'
        : `任何拿到链接的人都能免登录加载和保存“${file.filename}”。超级管理员可以将它推荐到首页。其他文件和标签仍受保护。${video(file.mediaType) ? '视频转换完成后才可播放。' : ''}`,
      run: async () => {
        const { shareId } = await request<{ shareId: string | null }>('items/visibility', {
          id: file.id,
          enabled: !open,
        })
        update({ ...file, shareId })
        if (shareId) share(shareId)
      },
    })
  }
  function remove() {
    ask({
      title: '永久删除这个文件？',
      accept: '永久删除',
      danger: true,
      text: `${file.filename} 将从媒体库和标签中移除，原件及其副本无法恢复。${open ? '外链将同时失效。' : ''}`,
      run: async () => {
        const result = await request<{ cleaned: boolean }>('items/delete', { id: file.id })
        removed(result.cleaned)
      },
    })
  }
  const content = (
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-5">
      <Item className="min-w-0 flex-1 basis-72 items-start p-0">
        <ItemMedia variant="icon">{video(file.mediaType) ? <Film /> : <Photo />}</ItemMedia>
        <ItemContent className="min-w-0 gap-3">
          <ItemTitle className="max-w-full">
            <h2 className="wrap-anywhere">{file.filename}</h2>
          </ItemTitle>
          {info ? (
            <Specs file={file} />
          ) : (
            <ItemDescription>
              {file.mediaType.split('/')[1].toUpperCase()} · {file.width && `${file.width} × ${file.height} · `}
              {bytes(file.size)} · {date(file.createdAt)}
            </ItemDescription>
          )}
          <ItemActions className="flex-wrap">
            {file.tags.map(t => (
              <Badge key={t.id} variant="secondary" asChild={file.owned} className="max-w-full">
                {file.owned ? (
                  <a href={viewPath('tags', t.id)}>
                    <span className="truncate"># {t.name}</span>
                  </a>
                ) : (
                  <span className="truncate">{t.name}</span>
                )}
              </Badge>
            ))}
            {file.owned && (
              <Button variant="outline" size="icon-sm" aria-label="编辑标签" onClick={() => edit(true)}>
                <Plus />
              </Button>
            )}
          </ItemActions>
        </ItemContent>
      </Item>
      <div className="grid min-w-0 gap-4 max-sm:w-full">
        <Item size="sm" className="p-0">
          <ItemContent>
            <ItemTitle>
              可见性
              <VisibilityLabel open={open} />
            </ItemTitle>
            <ItemDescription>{open ? '持链接可免登录加载' : '仅本人和超级管理员可查看'}</ItemDescription>
          </ItemContent>
          <ItemActions className="flex-wrap">
            {file.owned && (
              <Button variant="outline" size="sm" onClick={visibility}>
                {open ? '改为私密' : '设为公开'}
              </Button>
            )}
            {file.shareId && (
              <Button size="sm" variant="link" onClick={() => share(file.shareId ?? undefined)}>
                <Link2 data-icon="inline-start" />
                获取外链
              </Button>
            )}
          </ItemActions>
        </Item>
        <ItemActions className="flex-wrap">
          <DownloadFile file={file} />
          {file.owned && (
            <>
              <Button variant="outline" onClick={() => edit(true)}>
                <Tags data-icon="inline-start" />
                标签
              </Button>
              <Button variant="destructive" className="ml-auto" onClick={remove}>
                <Trash2 data-icon="inline-start" />
                删除
              </Button>
            </>
          )}
        </ItemActions>
      </div>
    </div>
  )
  return (
    <>
      {info ? (
        <Modal title="文件详情" close={close}>
          {content}
        </Modal>
      ) : (
        content
      )}
      {decision && <Confirm decision={decision} close={() => ask(undefined)} />}
      {editing && (
        <EditTags
          file={file}
          tags={tags}
          close={() => edit(false)}
          saved={next => {
            edit(false)
            update({ ...file, tags: next })
            refreshTags()
          }}
        />
      )}
    </>
  )
}
