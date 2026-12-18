'use client'
import { useState } from 'react'
import { Button } from '@9z/ui-shared/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@9z/ui-shared/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@9z/ui-shared/input-group'
import { Card, CardAction, CardContent, CardFooter, CardHeader, CardTitle } from '@9z/ui-shared/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@9z/ui-shared/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@9z/ui-shared/dropdown-menu'
import { Separator } from '@9z/ui-shared/separator'
import { Spinner } from '@9z/ui-shared/spinner'
import { Badge } from '@9z/ui-shared/badge'
import Globe from 'lucide-react/icons/globe'
import LockKeyhole from 'lucide-react/icons/lock-keyhole'
import ChevronDown from 'lucide-react/icons/chevron-down'
import Ellipsis from 'lucide-react/icons/ellipsis'
import ShieldCheck from 'lucide-react/icons/shield-check'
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
  useDialogFocus,
  useMenuFocus,
  type Decision,
} from './controls.js'
import { message } from './request.js'
import { useMediaSession } from './session.js'

function EditTags({
  file,
  tags,
  close,
  onCloseAutoFocus,
  saved,
}: {
  file: MediaFile
  tags: TagInfo[]
  close: () => void
  onCloseAutoFocus: (event: Event) => void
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
      onCloseAutoFocus={onCloseAutoFocus}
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
export type SharedLink = { shareId: string; onCloseAutoFocus: (event: Event) => void }
export function Share({ shareId, close, onCloseAutoFocus }: SharedLink & { close: () => void }) {
  return (
    <Modal
      title="公开外链"
      onCloseAutoFocus={onCloseAutoFocus}
      description="拿到链接的人可免登录加载这个文件。改回私密、删除或撤销授权后，此链接将永久失效。"
      close={close}
    >
      <FileActions shareId={shareId} copyLabel="复制外链" />
    </Modal>
  )
}
type FileActionsProps = {
  file: MediaFile
  update: (file: MediaFile) => void
  share: (link: SharedLink) => void
}

function accessNote(file: MediaFile) {
  return file.shareId ? '持有链接的人均可查看和保存' : '仅本人和超级管理员可查看'
}

function LinkItem({
  shareId,
  share,
  onCloseAutoFocus,
}: Pick<FileActionsProps, 'share'> & {
  shareId: string | null
  onCloseAutoFocus: (event: Event) => void
}) {
  return (
    shareId && (
      <DropdownMenuItem onSelect={() => share({ shareId, onCloseAutoFocus })}>
        <Link2 />
        获取外链
      </DropdownMenuItem>
    )
  )
}

export function VisibilityMenu({ file, update, share }: FileActionsProps) {
  const { request } = useMediaSession()
  const [decision, ask] = useState<Decision>()
  const focus = useMenuFocus(!!decision)
  if (!file.owned) return <VisibilityLabel open={!!file.shareId} />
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
        if (shareId) share({ shareId, onCloseAutoFocus: focus.onDialogClose })
      },
    })
  }
  const Icon = open ? Globe : LockKeyhole
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={focus.trigger}
            variant="secondary"
            className="gap-1.5 rounded-lg has-[>svg]:px-2.5 sm:has-[>svg]:px-3.5"
          >
            <span className="sr-only">可见性</span>
            <Icon className={open ? 'text-teal-700' : 'text-muted-foreground'} />
            {open ? '公开' : '私密'}
            <ChevronDown className="size-3 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" data-ui-theme="site" onCloseAutoFocus={focus.onMenuClose}>
          <DropdownMenuLabel className="text-xs text-muted-foreground">{accessNote(file)}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={visibility}>
            {open ? <LockKeyhole /> : <Globe />}
            {open ? '改为私密' : '设为公开'}
          </DropdownMenuItem>
          <LinkItem shareId={file.shareId} share={share} onCloseAutoFocus={focus.onDialogClose} />
        </DropdownMenuContent>
      </DropdownMenu>
      {decision && <Confirm decision={decision} close={() => ask(undefined)} onCloseAutoFocus={focus.onDialogClose} />}
    </>
  )
}

type FilePanelProps = FileActionsProps & {
  tags: TagInfo[]
  duration?: number
  removed: (cleaned: boolean) => void
  refreshTags: () => void
}

export function FilePanel({ file, tags, duration, update, removed, refreshTags, share }: FilePanelProps) {
  const { request } = useMediaSession()
  const [action, show] = useState<'delete' | 'edit' | 'add'>()
  const focus = useMenuFocus(!!action)
  const add = useDialogFocus()
  const close = () => show(undefined)
  const Icon = video(file.mediaType) ? Film : Photo
  return (
    <>
      <Collapsible defaultOpen asChild>
        <Card as="section" aria-label="文件信息" className="min-w-0 gap-0 py-0 shadow-xs">
          <CardHeader className="flex flex-wrap items-center gap-3 p-4 max-[375px]:gap-2 max-[375px]:px-3 sm:px-6">
            <CardTitle className="flex min-w-0 items-center gap-2.5">
              <Icon className="size-[18px] shrink-0 text-muted-foreground max-[375px]:hidden" />
              <h2 className="min-w-0 text-[17px] leading-6 font-semibold tracking-tight wrap-anywhere max-[375px]:text-base sm:text-[19px]">
                {file.filename}
              </h2>
            </CardTitle>
            <CardAction className="ml-auto flex items-center gap-1.5 max-[375px]:gap-1">
              <DownloadFile file={file} compact />
              {file.owned && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      ref={focus.trigger}
                      size="icon"
                      variant="outline"
                      aria-label="更多操作"
                      className="max-[375px]:w-8"
                    >
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    data-ui-theme="site"
                    className="w-44"
                    onCloseAutoFocus={focus.onMenuClose}
                  >
                    <DropdownMenuItem onSelect={() => show('edit')}>
                      <Tags />
                      编辑标签
                    </DropdownMenuItem>
                    <LinkItem shareId={file.shareId} share={share} onCloseAutoFocus={focus.onDialogClose} />
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => show('delete')}>
                      <Trash2 />
                      删除文件
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <Separator orientation="vertical" className="mx-1.5 data-[orientation=vertical]:h-5 max-sm:hidden" />
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="icon" className="group max-[375px]:w-8" aria-label="展开或收起资料">
                  <ChevronDown className="transition-transform group-aria-expanded:rotate-180" />
                </Button>
              </CollapsibleTrigger>
            </CardAction>
          </CardHeader>
          <CollapsibleContent>
            <CardContent className="mx-4 border-t px-0 py-5 sm:mx-6 sm:py-6">
              <Specs file={file} panel duration={duration} />
            </CardContent>
            <CardFooter className="flex-wrap justify-between gap-3 rounded-b-xl border-t bg-muted/45 px-4 py-3 sm:px-6 [.border-t]:pt-3">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {file.tags.map(t => (
                  <Badge
                    key={t.id}
                    variant="outline"
                    asChild={file.owned}
                    className="h-8 max-w-full rounded-full bg-background px-3 text-[13px]"
                  >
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
                  <Button
                    ref={add.trigger}
                    variant="outline"
                    size={file.tags.length ? 'icon-sm' : 'sm'}
                    aria-label="编辑标签"
                    aria-haspopup="dialog"
                    className="rounded-full border-dashed text-muted-foreground shadow-none"
                    onClick={() => show('add')}
                  >
                    <Plus />
                    {!file.tags.length && '添加标签'}
                  </Button>
                )}
              </div>
              <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <ShieldCheck className="size-4" />
                {accessNote(file)}
              </p>
            </CardFooter>
          </CollapsibleContent>
        </Card>
      </Collapsible>
      {action === 'delete' && (
        <Confirm
          decision={{
            title: '永久删除这个文件？',
            accept: '永久删除',
            danger: true,
            text: `${file.filename} 将从媒体库和标签中移除，原件及其副本无法恢复。${file.shareId ? '外链将同时失效。' : ''}`,
            run: async () => {
              const result = await request<{ cleaned: boolean }>('items/delete', { id: file.id })
              removed(result.cleaned)
            },
          }}
          close={close}
          onCloseAutoFocus={focus.onDialogClose}
        />
      )}
      {(action === 'edit' || action === 'add') && (
        <EditTags
          file={file}
          tags={tags}
          close={close}
          onCloseAutoFocus={action === 'edit' ? focus.onDialogClose : add.onDialogClose}
          saved={next => {
            close()
            update({ ...file, tags: next })
            refreshTags()
          }}
        />
      )}
    </>
  )
}
