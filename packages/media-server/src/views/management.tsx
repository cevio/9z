'use client'
import { useState, useEffect } from 'react'
import { AdminPagination } from '@9z/admin-server/pagination'
import { Button } from '@9z/ui-shared/button'
import { AspectRatio } from '@9z/ui-shared/aspect-ratio'
import { Avatar, AvatarFallback } from '@9z/ui-shared/avatar'
import { Badge } from '@9z/ui-shared/badge'
import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardTitle } from '@9z/ui-shared/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@9z/ui-shared/empty'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@9z/ui-shared/input-group'
import { Item, ItemMedia, ItemTitle, ItemDescription, ItemContent } from '@9z/ui-shared/item'
import { Progress } from '@9z/ui-shared/progress'
import { Skeleton } from '@9z/ui-shared/skeleton'
import { Spinner } from '@9z/ui-shared/spinner'
import { FieldLabel } from '@9z/ui-shared/field'
import { Switch } from '@9z/ui-shared/switch'
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@9z/ui-shared/table'
import Search from 'lucide-react/icons/search'
import Trash2 from 'lucide-react/icons/trash-2'
import FileVideo from 'lucide-react/icons/file-video'
import Maximize2 from 'lucide-react/icons/maximize-2'
import { managementPath, pages } from '../protocol/routes.js'
import { canRecommend, adminLimit, states, uploadStates, video } from '../protocol/media.js'
import type { Accounts, BackInput, Uploads, MediaDetails, Visibility } from '../protocol/views.js'
import {
  Cover,
  Confirm,
  type Decision,
  DownloadFile,
  FileActions,
  FilePreview,
  Modal,
  FilterSelect,
  MediaErrorAlert,
  Specs,
  VisibilityFilter,
  VisibilityLabel,
  bytes,
  date,
} from './controls.js'
import { message } from './request.js'
import { useMediaSession } from './session.js'

type Person = Accounts['items'][number]
type Row = Uploads['items'][number]
type Params = {
  page: number
  keyword?: string
  kind?: string
  status?: string
  visibility?: Visibility
  enabled?: boolean
}
const statuses = {
  all: '全部状态',
  ...uploadStates,
  ...Object.fromEntries(Object.entries(states).filter(([key]) => key !== 'not-applicable')),
}
function UploadStatus({ row }: { row: Row }) {
  if (row.deleted) return <Badge variant="outline">{uploadStates.deleted}</Badge>
  if (row.status === 'failed') return <Badge variant="destructive">{uploadStates['failed-upload']}</Badge>
  if (row.status === 'uploading') return <Badge variant="secondary">{uploadStates.uploading}</Badge>
  if (!row.playback || row.playback === 'not-applicable')
    return <Badge variant="secondary">{uploadStates['ready-upload']}</Badge>
  return <Badge variant={row.playback === 'failed' ? 'destructive' : 'secondary'}>{states[row.playback]}</Badge>
}

function Account({ user }: { user: { nick_name?: string | null; email?: string; id: string } }) {
  const name = user.nick_name || user.email || user.id
  return (
    <Item size="sm" className="min-w-0 flex-nowrap p-0">
      <ItemMedia>
        <Avatar aria-hidden="true">
          <AvatarFallback>{name[0]}</AvatarFallback>
        </Avatar>
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="max-w-full">
          <span className="truncate">{name}</span>
        </ItemTitle>
        {user.nick_name && <ItemDescription className="truncate">{user.email}</ItemDescription>}
      </ItemContent>
    </Item>
  )
}

function UploadCard({ row, inspect, priority }: { row: Row; inspect: (row: Row) => void; priority: boolean }) {
  return (
    <Card className="relative min-w-0 gap-3 overflow-hidden pt-0 pb-4 focus-within:ring-2 focus-within:ring-ring">
      <AspectRatio ratio={1.8}>
        {row.mediaId ? (
          <Cover id={row.mediaId} type={row.mediaType} priority={priority} />
        ) : (
          <Empty className="size-full bg-muted p-0 md:p-0">
            <EmptyMedia variant="icon">{row.deleted ? <Trash2 /> : <FileVideo />}</EmptyMedia>
          </Empty>
        )}
      </AspectRatio>
      <CardHeader className="min-w-0 items-center px-4">
        <CardTitle className="min-w-0">
          <Button
            variant="link"
            aria-label={`查看 ${row.filename}`}
            className="h-auto max-w-full p-0 after:absolute after:inset-0"
            onClick={() => inspect(row)}
          >
            <span className="truncate">{row.filename}</span>
          </Button>
        </CardTitle>
        <CardAction>
          <UploadStatus row={row} />
        </CardAction>
      </CardHeader>
      <CardFooter className="justify-between gap-2 px-4">
        <CardDescription className="truncate">
          {row.user?.nick_name || row.user?.email || row.owner} · {bytes(row.size)}
        </CardDescription>
        {row.mediaId ? (
          <VisibilityLabel open={row.public} />
        ) : (
          <CardDescription className="shrink-0">
            <time dateTime={row.createdAt}>{date(row.createdAt).slice(0, 10)}</time>
          </CardDescription>
        )}
      </CardFooter>
    </Card>
  )
}

function Inspect({ row, close }: { row: Row; close: () => void }) {
  const { request } = useMediaSession()
  const [file, setFile] = useState<MediaDetails>()
  const [saving, save] = useState(false)
  const [error, fail] = useState('')
  const [zoom, setZoom] = useState(false)
  const [query, retry] = useState({ id: row.mediaId })
  useEffect(() => {
    if (!query.id) return
    const c = new AbortController()
    request<MediaDetails>('items/read', query, c.signal)
      .then(setFile)
      .catch(e => {
        if (!c.signal.aborted) fail(message(e))
      })
    return () => c.abort()
  }, [query, request])
  async function recommend(enabled: boolean) {
    if (!file) return
    save(true)
    try {
      const result = await request<{ recommended: boolean }>('manage/recommend', { id: file.id, enabled })
      setFile({ ...file, recommended: result.recommended })
    } catch (error) {
      setFile(undefined)
      fail(message(error))
    } finally {
      save(false)
    }
  }
  const isVideo = video(row.mediaType)
  return (
    <Modal title="上传详情" theme="control" close={close} wide={zoom}>
      {row.mediaId && !file && !error && <Skeleton className="aspect-video w-full" />}
      {file &&
        (isVideo && file.conversion.status !== 'ready' ? (
          <AspectRatio ratio={16 / 9} className="overflow-hidden rounded-lg">
            <Cover id={file.id} type={file.mediaType} priority />
          </AspectRatio>
        ) : (
          <FilePreview
            file={file}
            className={
              isVideo
                ? 'aspect-video w-full rounded-lg bg-black'
                : zoom
                  ? 'w-full'
                  : 'max-h-64 w-full rounded-lg object-contain'
            }
          />
        ))}
      {error && (
        <MediaErrorAlert
          error={error}
          retry={() => {
            fail('')
            retry({ id: row.mediaId })
          }}
        />
      )}
      <Item className="min-w-0 flex-nowrap p-0">
        <ItemContent className="min-w-0">
          <ItemTitle className="max-w-full wrap-anywhere">{row.filename}</ItemTitle>
        </ItemContent>
        <UploadStatus row={row} />
      </Item>
      <Account user={row.user ?? { id: row.owner }} />
      {file ? (
        <>
          <Item variant="outline" size="sm" className="flex-nowrap">
            <ItemContent>
              <ItemTitle>
                <FieldLabel htmlFor="home-recommend">推荐到首页</FieldLabel>
              </ItemTitle>
              <ItemDescription>
                {!file.shareId
                  ? '仅文件所有者公开后可推荐'
                  : isVideo && file.conversion.status !== 'ready'
                    ? '视频可播放后才能推荐'
                    : '首页已添加对应区块时，按系统设置展示'}
              </ItemDescription>
            </ItemContent>
            <VisibilityLabel open={!!file.shareId} />
            <Switch
              id="home-recommend"
              checked={!!file.recommended}
              onCheckedChange={recommend}
              disabled={saving || (!file.recommended && !canRecommend(file.shareId, file.conversion.status))}
            />
          </Item>
          <Specs file={file} />
          <div className="flex flex-wrap gap-2 text-sm empty:hidden">
            {file.tags.map(t => (
              <Badge variant="outline" key={t.id} className="max-w-full">
                <span className="truncate"># {t.name}</span>
              </Badge>
            ))}
          </div>
          <FileActions shareId={file.shareId}>
            {!isVideo && (
              <Button onClick={() => setZoom(!zoom)}>
                <Maximize2 data-icon="inline-start" />
                {zoom ? '还原' : '放大预览'}
              </Button>
            )}
            <DownloadFile file={file} />
          </FileActions>
        </>
      ) : (
        !row.mediaId && (
          <Item variant="muted">
            <ItemContent>
              <ItemDescription>
                {row.deleted ? '原件已删除，无法预览' : `已上传 ${bytes(row.offset)} / ${bytes(row.size)}`} ·{' '}
                {date(row.createdAt)}
              </ItemDescription>
              {row.status === 'uploading' && !row.deleted && (
                <Progress aria-label={row.filename} value={row.offset} max={row.size} />
              )}
            </ItemContent>
          </Item>
        )
      )}
    </Modal>
  )
}
export function Management({ menu, initial }: Omit<BackInput, 'shell' | 'access'>) {
  const { request } = useMediaSession()
  const access = menu === 'access'
  const [data, show] = useState(initial)
  const [filters, filter] = useState<Params>()
  const [error, fail] = useState('')
  const [decision, ask] = useState<Decision>()
  const [detail, inspect] = useState<Row>()
  const [busy, wait] = useState(false)
  const params = filters ?? { page: 1 }
  function change(patch: Partial<Params>) {
    filter({ ...params, page: 1, ...patch })
  }
  useEffect(() => {
    if (!filters) return
    const c = new AbortController()
    wait(true)
    fail('')
    const timer = setTimeout(
      () =>
        request<Accounts | Uploads>(managementPath(menu), filters, c.signal)
          .then(list => {
            if (c.signal.aborted) return
            if (!list.items.length && filters.page > 1)
              filter({ ...filters, page: Math.max(1, Math.ceil(list.total / adminLimit)) })
            else show(list)
          })
          .catch(e => {
            if (!c.signal.aborted) fail(message(e))
          })
          .finally(() => {
            if (!c.signal.aborted) wait(false)
          }),
      180,
    )
    return () => {
      clearTimeout(timer)
      c.abort()
    }
  }, [filters, menu, request])
  function toggle(user: Person) {
    const enabled = !user.enabled
    ask({
      title: enabled ? '为此用户开通媒体库？' : '撤销媒体使用权限？',
      accept: enabled ? '确认开通' : '确认撤销',
      danger: !enabled,
      text: `${user.email}${enabled ? ' 将能上传和管理自己的图片和视频。' : ' 将无法使用媒体库，所有已公开的外链都会永久失效。已上传文件会保留。'}`,
      run: async () => {
        await request('manage/save', { userId: user.id, enabled })
        filter({ ...params })
      },
    })
  }
  return (
    <div className="flex min-w-0 flex-col gap-5 sm:px-3 sm:pt-5">
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{pages[menu]}</h1>
        <p className="text-sm text-muted-foreground">
          {access
            ? '超级管理员默认开通。普通成员和管理员需单独授权，开通后只能管理自己的媒体。'
            : '查看所有用户的上传记录。可预览和下载已完成的文件。'}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="sm:w-72">
          <InputGroupInput
            type="search"
            aria-label="搜索"
            placeholder={access ? '搜索昵称或邮箱' : '搜索文件名、昵称或邮箱'}
            maxLength={160}
            value={params.keyword ?? ''}
            onChange={e => change({ keyword: e.target.value || undefined })}
          />
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
        </InputGroup>
        {access ? (
          <FilterSelect
            theme="control"
            label="开通状态"
            value={params.enabled?.toString()}
            options={{ all: '全部用户', true: '已开通', false: '未开通' }}
            change={v => change({ enabled: v ? v === 'true' : undefined })}
          />
        ) : (
          <>
            <FilterSelect
              theme="control"
              label="文件类型"
              options={{ all: '全部类型', image: '图片', video: '视频' }}
              value={params.kind}
              change={kind => change({ kind })}
            />
            <FilterSelect
              theme="control"
              label="上传状态"
              options={statuses}
              value={params.status}
              change={status => change({ status })}
            />
            <VisibilityFilter value={params.visibility} change={visibility => change({ visibility })} />
          </>
        )}
        {busy && <Spinner />}
        {filters && (
          <Button variant="ghost" onClick={() => filter({ page: 1 })}>
            清空筛选
          </Button>
        )}
      </div>
      {error ? (
        <MediaErrorAlert error={error} retry={() => filter({ ...params })} />
      ) : !data.items.length ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Search />
            </EmptyMedia>
            <EmptyDescription>没有匹配的记录</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : access ? (
        <Card className="min-w-0 overflow-hidden py-0">
          <Table aria-busy={busy} className="table-fixed">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="pl-4">用户</TableHead>
                <TableHead className="hidden w-36 sm:table-cell">当前状态</TableHead>
                <TableHead className="w-24 pr-4 text-right">使用权限</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data as Accounts).items.map(user => (
                <TableRow key={user.id}>
                  <TableCell className="py-3 pl-4">
                    <Account user={user} />
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Badge variant={user.enabled ? 'secondary' : 'outline'}>{user.enabled ? '已开通' : '未开通'}</Badge>
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    <Switch
                      disabled={busy}
                      aria-label={`${user.enabled ? '撤销授权' : '开通权限'} · ${user.nick_name || user.email}`}
                      checked={user.enabled}
                      onCheckedChange={() => toggle(user)}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      ) : (
        <div aria-busy={busy} className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {(data as Uploads).items.map((row, index) => (
            <UploadCard key={row.id} row={row} inspect={inspect} priority={index === 0} />
          ))}
        </div>
      )}
      <AdminPagination
        label={`${pages[menu]}分页`}
        page={data.page}
        pageSize={adminLimit}
        total={data.total}
        onPageChange={page => change({ page })}
      />
      {detail && <Inspect row={detail} close={() => inspect(undefined)} />}
      {decision && <Confirm theme="control" decision={decision} close={() => ask(undefined)} />}
    </div>
  )
}
