'use client'
import type { ComponentProps } from 'react'
import { isSortable } from '@dnd-kit/react/sortable'
import { AccountMenu } from '@9z/home-shared/account-menu'
import type { HomeAccount } from '@9z/home-shared'
import { sharePath } from '../protocol/routes.js'
import {
  emptyResumeDocument,
  sharePageSize,
  workspaceTag,
  type CreatedShare,
  type ResumeWorkspace,
  type SharePage,
  type ResumeRecord,
  type ResumeShare,
} from '../protocol/contracts.js'
import type { Theme, EntryKind, EditKind, Edit, ChapterKey, Entry } from './presentation.js'
import { request as send, errorText, RequestError } from './client.js'
import { Alert, AlertTitle, AlertDescription } from '@9z/ui-shared/alert'
import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@9z/ui-shared/dropdown-menu'
import { Field, FieldLabel } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { Separator } from '@9z/ui-shared/separator'
import { Spinner } from '@9z/ui-shared/spinner'
import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import Trash2 from 'lucide-react/icons/trash-2'
import Eye from 'lucide-react/icons/eye'
import Plus from 'lucide-react/icons/plus'
import FileText from 'lucide-react/icons/file-text'
import Ellipsis from 'lucide-react/icons/ellipsis'
import Pencil from 'lucide-react/icons/pencil'
import Save from 'lucide-react/icons/save'
import Link2 from 'lucide-react/icons/link-2'
import Settings2 from 'lucide-react/icons/settings-2'
import LockKeyhole from 'lucide-react/icons/lock-keyhole'
import Copy from 'lucide-react/icons/copy'
import RefreshCw from 'lucide-react/icons/refresh-cw'
import Undo2 from 'lucide-react/icons/undo-2'
import CircleAlert from 'lucide-react/icons/circle-alert'
import SquareArrowOutUpRight from 'lucide-react/icons/square-arrow-out-up-right'
import Link2Off from 'lucide-react/icons/link-2-off'
import { AdminPagination } from '@9z/admin-server/pagination'
import { DragDropProvider } from '@dnd-kit/react'
import {
  themes,
  keyName,
  isEntry,
  join,
  padded,
  labelOf,
  statusOf,
  time,
  contactOf,
  fromDocument,
  toDocument,
  previewDocument,
  entryLimit,
} from './presentation.js'
import { Choice, Popup, Confirm, Status, useInteractive } from './controls.js'
import { ThemePicker, PrivatePreview } from './reader.js'
import { EditorPanel, Sortable, EditableTitle, Chapter } from './editor.js'
function Result({ result, close }: { result: CreatedShare; close: () => void }) {
  const {
    code,
    share: { theme, revision, expiresAt },
  } = result
  const input = useRef<HTMLInputElement>(null)
  const [feedback, setFeedback] = useState('')
  const url = location.origin + sharePath(code)
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setFeedback('已复制分享链接')
    } catch {
      input.current?.select()
      setFeedback('请手动复制已选中的链接')
    }
  }
  return (
    <Popup
      title="分享链接已创建"
      description={join(`第 ${revision} 版`, themes[theme], `有效至 ${time(expiresAt)}（北京时间）`)}
      close={close}
      footer={
        <>
          <Button variant="outline" asChild>
            <a href={url} target="_blank" rel="noopener">
              <SquareArrowOutUpRight />
              打开分享页
            </a>
          </Button>
          <Button onClick={copy}>
            <Copy />
            复制链接
          </Button>
        </>
      }
    >
      <Alert>
        <LockKeyhole />
        <AlertTitle>请在关闭前保存链接和访问码</AlertTitle>
        <AlertDescription>仅展示一次，关闭后无法找回。</AlertDescription>
      </Alert>
      <Field>
        <FieldLabel htmlFor="share-link">分享链接</FieldLabel>
        <Input readOnly ref={input} id="share-link" value={url} onFocus={e => e.target.select()} />
      </Field>
      <Field>
        <FieldLabel htmlFor="share-code">访问码</FieldLabel>
        <Input id="share-code" readOnly value={code} onFocus={e => e.target.select()} />
      </Field>
      <p role="status" className="text-xs text-muted-foreground">
        {feedback}
      </p>
    </Popup>
  )
}

type Selection = { kind: EditKind; item?: string | null }
type Undo = { kind: EntryKind; row: Entry; after?: string; before?: string; index: number }
type Props = { workspaceKey: string; record: ResumeRecord | null; previewInitially: boolean; account: HomeAccount }
const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start' })
const dateOf = (days: string) => time(new Date(Date.now() + Number(days) * 86400000).toISOString())

export function Owner({ workspaceKey, record, previewInitially, account }: Props) {
  const interactive = useInteractive()
  const [mode, setMode] = useState(previewInitially ? 'preview' : 'edit')
  const [doc, setDoc] = useState(() => fromDocument(record?.document ?? emptyResumeDocument))
  const [saved, setSaved] = useState(doc)
  const [publicDraft, setPublicDraft] = useState(() => (previewInitially ? previewDocument(doc) : null))
  const [version, setVersion] = useState(record)
  const revision = version?.revision ?? 0
  const stale = mode === 'stale'
  function request<T>(operation: string, input: unknown, signal: AbortSignal) {
    return send<T>(operation, input, signal, workspaceTag(workspaceKey, version?.id))
  }
  const [conflict, setConflict] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<CreatedShare | null>(null)
  const [loading, setLoading] = useState(false)
  const [shares, setShares] = useState<ResumeShare[]>([])
  const [total, setTotal] = useState(0)
  const [target, selectShare] = useState<ResumeShare>()
  const [sharePage, setSharePage] = useState(1)
  const writing = useRef<AbortController | null>(null)
  const reading = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      writing.current?.abort()
      reading.current?.abort()
    },
    [],
  )
  function go(next: string) {
    if (writing.current) return
    if (next !== 'result') setResult(null)
    if (next !== 'shares') reading.current?.abort()
    setError('')
    setMode(next)
  }
  async function run(action: (signal: AbortSignal) => Promise<() => void>) {
    if (writing.current) return
    const controller = new AbortController()
    writing.current = controller
    setBusy(true)
    setError('')
    try {
      const done = await action(controller.signal)
      if (controller.signal.aborted) return
      writing.current = null
      done()
    } catch (reason) {
      if (controller.signal.aborted) return
      if (reason instanceof RequestError && reason.status === 412) return setMode('stale')
      if (reason instanceof RequestError && reason.status === 409) {
        setConflict(true)
        setMode('edit')
      } else if (mode === 'remove' || mode === 'reload') setMode('edit')
      else if (mode === 'one' || mode === 'all') setMode('shares')
      setError(errorText(reason))
    } finally {
      writing.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  function replace(value: ResumeRecord | null) {
    const draft = fromDocument(value?.document ?? emptyResumeDocument)
    setSaved(draft)
    setPublicDraft(null)
    setDoc(draft)
    setSummary(draft.inline)
    setVersion(value)
    setConflict(false)
    track(null)
    go('edit')
  }
  const reload = () =>
    run(async signal => {
      const value = await request<ResumeWorkspace>('workspace/read', {}, signal)
      return () => replace(value.resume)
    })
  const erase = () =>
    run(async signal => {
      await request('draft/delete', { expectedRevision: revision }, signal)
      return () => {
        replace(null)
        setShares([])
        setTotal(0)
        setTheme('navy')
      }
    })
  const [sort, setSort] = useState(false)
  const [typing, setTyping] = useState('')
  const [summary, setSummary] = useState(doc.inline)
  const [selection, choose] = useState<Selection>({ kind: 'basic' })
  const [active, setActive] = useState('basic')
  const [undo, track] = useState<Undo | null>(null)
  const [missing, setMissing] = useState(false)
  const [theme, setTheme] = useState<Theme>('navy')
  const [choice, setChoice] = useState<Theme>('navy')
  const [returnTo, setReturn] = useState('edit')
  const [days, setDays] = useState('7')
  const [note, setNote] = useState('')
  const scroll = useRef(0)
  const preview = ['preview', 'proof'].includes(mode) || (mode === 'picker' && returnTo === 'preview')
  const editing = mode === 'inline'
  const dirty = JSON.stringify(doc) !== JSON.stringify(saved)
  const pending = busy
  const blocked = !!typing || editing || pending
  const locked = blocked || sort
  const status =
    typing || editing
      ? '正在编辑文字'
      : pending
        ? '正在保存…'
        : sort
          ? '正在排序'
          : conflict
            ? '版本冲突'
            : dirty
              ? '有未保存的修改'
              : !revision
                ? '尚未保存'
                : `已保存 · 第 ${revision} 版`
  const change = (kind: EditKind, value: unknown) => setDoc(d => ({ ...d, [kind]: value }))
  const back = () => go('edit')
  const restore = () => {
    go('edit')
    requestAnimationFrame(() => window.scrollTo(0, scroll.current))
  }
  useEffect(() => {
    if (!undo) return
    const timer = setTimeout(() => track(null), 10000)
    return () => clearTimeout(timer)
  }, [undo])
  useEffect(() => {
    if (stale) {
      window.location.reload()
      return
    }
    if (!dirty && !typing && !editing) return
    const leave = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', leave)
    return () => window.removeEventListener('beforeunload', leave)
  }, [dirty, typing, editing, stale])
  useLayoutEffect(() => {
    if (mode === 'inline') requestAnimationFrame(() => jump('chapter-inline'))
  }, [mode])
  useEffect(() => {
    function identify() {
      const chapters = ['basic', ...doc.display.order]
      const atBottom = window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2
      const id = chapters
        .filter(k => (document.getElementById(`chapter-${k}`)?.getBoundingClientRect().top ?? Infinity) <= 144)
        .at(-1)
      setActive(atBottom ? chapters[chapters.length - 1] : id || 'basic')
    }
    window.addEventListener('scroll', identify, { passive: true })
    return () => window.removeEventListener('scroll', identify)
  }, [doc.display.order])
  const edit: Edit = (kind, item, adding = false) => {
    if (locked) return
    setMissing(false)
    if (kind === 'inline') setSummary(doc.inline)
    choose({ kind, item })
    go(adding ? 'entry' : kind)
  }
  const navigate = (key: string) => (key === 'display' ? edit('display') : jump(`chapter-${key}`))
  const chapterItems = [['basic', '基本信息'], ...doc.display.order.map(k => [k, keyName(k)])]
  function remove(kind: EntryKind, item: string) {
    if (locked) return
    choose({ kind, item })
    go('discard')
  }
  const move: NonNullable<ComponentProps<typeof DragDropProvider>['onDragEnd']> = ({
    canceled,
    operation: { source, target },
  }) => {
    setSort(false)
    if (canceled || !target || !isSortable(source) || source.initialIndex === source.index) return
    const kind = String(source.group)
    if (kind !== 'chapters' && !isEntry(kind)) return
    const order = kind === 'chapters' ? doc.display.order : doc[kind]
    const from = order.findIndex(v => (typeof v === 'string' ? v : v.id) === source.id)
    const to = source.index
    if (from < 0 || to < 0 || to >= order.length) return
    const next: (Entry | ChapterKey)[] = order.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    if (kind === 'chapters') change('display', { ...doc.display, order: next })
    else change(kind, next)
  }
  const deletionList = isEntry(selection.kind) ? doc[selection.kind] : []
  const removal = deletionList.find(r => r.id === selection.item)
  function dropItem() {
    if (!removal || !isEntry(selection.kind)) return
    const index = deletionList.indexOf(removal)
    track({
      kind: selection.kind,
      row: removal,
      after: deletionList[index + 1]?.id,
      before: deletionList[index - 1]?.id,
      index,
    })
    change(
      selection.kind,
      deletionList.filter(r => r !== removal),
    )
    back()
  }
  function undoDelete() {
    if (!undo) return
    const { kind, row, after, before, index } = undo
    const list = doc[kind].slice(),
      next = list.findIndex(v => v.id === after),
      previous = list.findIndex(v => v.id === before)
    list.splice(next >= 0 ? next : previous >= 0 ? previous + 1 : index, 0, row)
    change(kind, list)
    track(null)
  }
  function save(share = false, keepPanel = false) {
    if (locked || conflict) return
    if (share && (!doc.basic.name.trim() || !doc.basic.title.trim())) {
      edit('basic')
      setMissing(true)
      return
    }
    if (!preview) scroll.current = window.scrollY
    function finish() {
      if (share) {
        setReturn(preview ? 'preview' : 'edit')
        setDays('7')
        setNote('')
        setChoice(theme)
        go('create')
      } else if (!keepPanel) go('edit')
    }
    if (share && !dirty && revision) {
      finish()
      return
    }
    return run(async signal => {
      const value = await request<ResumeRecord>(
        'draft/save',
        { expectedRevision: revision, document: toDocument(doc) },
        signal,
      )
      return () => {
        const draft = fromDocument(value.document)
        setDoc(draft)
        setSaved(draft)
        setVersion(value)
        finish()
      }
    })
  }
  function showPreview(proof = false) {
    try {
      setPublicDraft(previewDocument(doc))
      if (!proof) setTheme(choice)
      go(proof ? 'proof' : 'preview')
    } catch (reason) {
      setError(errorText(reason))
    }
  }
  function picker() {
    if (!preview) scroll.current = window.scrollY
    setChoice(theme)
    setReturn(preview ? 'preview' : 'edit')
    go('picker')
  }
  const create = () =>
    run(async signal => {
      const created = await request<CreatedShare>(
        'shares/create',
        { expectedRevision: revision, theme: choice, days: Number(days), note },
        signal,
      )
      return () => {
        setResult(created)
        go('result')
      }
    })
  async function openShares(page = 1) {
    if (writing.current) return
    reading.current?.abort()
    const controller = new AbortController()
    reading.current = controller
    setSharePage(page)
    setLoading(true)
    go('shares')
    try {
      const result = await request<SharePage>('shares/list', { page }, controller.signal)
      if (controller.signal.aborted) return
      setShares(result.items)
      setTotal(result.total)
    } catch (reason) {
      if (!controller.signal.aborted)
        setMode(reason instanceof RequestError && reason.status === 412 ? 'stale' : 'listError')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }
  const closeShare = () => openShares(sharePage)
  const revoke = () =>
    run(async signal => {
      if (mode === 'one' && target) await request('shares/revoke', { id: target.id }, signal)
      else if (mode === 'all') await request('shares/revoke-all', {}, signal)
      return closeShare
    })
  if (stale) return null
  const panel = selection.kind
  const editingPanel = panel !== 'inline' && (mode === 'entry' || mode === panel)
  const titleInput = (key: 'name' | 'title', label: string) => (
    <EditableTitle
      disabled={editing || pending || sort}
      title={label}
      large={key === 'name'}
      value={doc.basic[key]}
      commit={v => change('basic', { ...doc.basic, [key]: v })}
      active={typing === key}
      activate={v => setTyping(v ? key : '')}
    />
  )
  const settings = (
    <>
      <Settings2 />
      显示设置
    </>
  )
  const member = <AccountMenu account={account} compact disabled={locked} />
  const failure = error && (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertTitle>{error}</AlertTitle>
    </Alert>
  )
  return (
    <>
      {preview && failure}
      {preview && publicDraft ? (
        <PrivatePreview
          key={theme}
          doc={publicDraft}
          theme={mode === 'proof' ? choice : theme}
          proof={mode === 'proof'}
          back={mode === 'proof' ? () => go('create') : restore}
          pick={picker}
          share={() => save(true)}
        />
      ) : (
        <div inert={!interactive} className="min-h-[calc(100dvh)]">
          <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b bg-background px-3 py-2 sm:px-5 sm:py-3 lg:px-6">
            <div className="flex items-center gap-2.5 max-md:w-full">
              <span className="flex size-8 items-center justify-center rounded-lg bg-secondary text-primary">
                <FileText className="size-4" />
              </span>
              <h1 className="text-sm font-semibold">我的简历</h1>
              <span role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span
                  className={
                    'size-1.5 rounded-full ' +
                    (dirty || locked ? 'bg-amber-600' : revision ? 'bg-emerald-700' : 'bg-stone-400')
                  }
                />
                {status}
              </span>
              <div className="ml-auto md:hidden">{member}</div>
            </div>
            <div className="flex items-center gap-1.5 max-md:w-full">
              <div className="mr-auto min-w-0 flex-1 lg:hidden">
                <Choice
                  disabled={locked}
                  value={active}
                  className="w-full min-w-0 md:w-32"
                  label="章节目录"
                  onChange={navigate}
                  items={[...chapterItems, ['display', '显示设置']]}
                />
              </div>
              <Button size="sm" variant="ghost" disabled={locked} onClick={picker} aria-label="预览">
                <Eye />
                <span className="hidden sm:inline">预览</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={locked}
                onClick={() => openShares()}
                className="hidden md:inline-flex"
              >
                分享管理
              </Button>
              {!!revision && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="hidden text-destructive hover:text-destructive lg:inline-flex"
                  disabled={locked || conflict}
                  onClick={() => go('remove')}
                >
                  删除简历
                </Button>
              )}
              <Button size="sm" disabled={locked || conflict} onClick={() => save()} aria-label="保存草稿">
                {pending ? <Spinner /> : <Save />}
                <span className="hidden sm:inline">保存草稿</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={locked || conflict}
                onClick={() => save(true)}
                aria-label="分享简历"
              >
                <Link2 />
                <span className="hidden sm:inline">分享简历</span>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon-sm" variant="ghost" disabled={locked} className="lg:hidden" aria-label="更多操作">
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent data-ui-theme="site" align="end">
                  <DropdownMenuItem onSelect={() => edit('display')}>{settings}</DropdownMenuItem>
                  <DropdownMenuItem disabled={locked} onSelect={() => openShares()}>
                    <Link2 />
                    分享管理
                  </DropdownMenuItem>
                  {!!revision && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={locked || conflict}
                        variant="destructive"
                        onSelect={() => go('remove')}
                      >
                        <Trash2 />
                        删除简历
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              <div className="hidden md:block">{member}</div>
            </div>
          </header>
          <div className="flex items-start">
            <aside className="sticky top-[61px] hidden h-[calc(100dvh-61px)] w-[222px] shrink-0 flex-col gap-1 overflow-y-auto border-r p-4 pt-8 lg:flex">
              <h2 className="mb-2 px-3 text-xs font-semibold tracking-wider text-muted-foreground">章节目录</h2>
              {chapterItems.map(([key, title], i) => (
                <Button
                  key={key}
                  disabled={locked}
                  variant={active === key ? 'secondary' : 'ghost'}
                  className={`h-10 w-full justify-start gap-3 px-3 text-sm ${active === key ? 'text-primary' : 'font-normal'}`}
                  aria-current={active === key ? 'location' : undefined}
                  onClick={() => navigate(key)}
                >
                  <span className="font-mono text-[11px] text-muted-foreground">{padded(i + 1)}</span>
                  {title}
                  {isEntry(key) && <span className="ml-auto text-xs text-muted-foreground">{doc[key].length}</span>}
                </Button>
              ))}
              <Separator className="my-3" />
              <Button
                className="h-10 justify-start gap-3 px-3 font-normal"
                variant="ghost"
                disabled={locked}
                onClick={() => edit('display')}
              >
                {settings}
              </Button>
            </aside>
            <main className="min-w-0 flex-1 px-0 py-0 sm:px-5 sm:py-6 lg:py-8">
              <div className="mx-auto max-w-[900px] space-y-4">
                {failure}
                {conflict && (
                  <Alert variant="destructive">
                    <CircleAlert />
                    <AlertTitle>简历已在其他位置更新</AlertTitle>
                    <AlertDescription>
                      本地修改已保留。请先复制需要保留的内容。
                      <Button size="sm" variant="outline" onClick={() => go('reload')}>
                        读取最新版本
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}
                <article className="min-h-[85vh] bg-background pt-9 pr-4 pb-16 pl-8 sm:rounded-sm sm:border sm:p-12 sm:shadow-[0_12px_42px_#32220a08] xl:px-[72px] xl:py-14">
                  <div id="chapter-basic" className="scroll-mt-52 space-y-3 border-b pb-5 md:scroll-mt-36">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
                        {titleInput('name', '姓名')}
                        {titleInput('title', '职业标题')}
                      </div>
                      <div className="grid shrink-0 justify-items-end gap-2 pt-1">
                        <span className="hidden font-mono text-xs tracking-[.2em] text-muted-foreground sm:inline">
                          RÉSUMÉ
                        </span>
                        <Badge variant="secondary" className="font-normal text-primary">
                          <LockKeyhole />
                          私人草稿
                        </Badge>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
                      <span className="max-w-full leading-6 break-words">
                        {contactOf(doc, true) || '填写城市和联系方式'}
                      </span>
                      <Button
                        className="h-7 px-1"
                        size="sm"
                        variant="ghost"
                        disabled={locked}
                        onClick={() => edit('basic')}
                      >
                        <Pencil className="size-3.5" />
                        编辑资料
                      </Button>
                    </div>
                  </div>
                  <DragDropProvider onDragStart={() => setSort(true)} onDragEnd={move}>
                    <div className="mt-7 space-y-8">
                      {doc.display.order.map((kind, index) => (
                        <Sortable
                          key={kind}
                          kind="chapters"
                          disabled={blocked}
                          id={kind}
                          index={index}
                          title={keyName(kind)}
                        >
                          <Chapter
                            blocked={blocked}
                            kind={kind}
                            doc={doc}
                            edit={edit}
                            remove={remove}
                            inline={editing && kind === 'inline'}
                            summary={summary}
                            setSummary={setSummary}
                            accept={() => {
                              change('inline', summary)
                              go('edit')
                            }}
                            cancel={() => go('edit')}
                          />
                        </Sortable>
                      ))}
                    </div>
                  </DragDropProvider>
                </article>
              </div>
            </main>
          </div>
          {undo && (
            <div
              role="status"
              className="fixed bottom-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-4 rounded-lg border bg-background py-2 pr-2 pl-4 text-sm whitespace-nowrap shadow-lg"
            >
              <span className="max-w-[55vw] truncate">已删除「{labelOf(undo.row)}」</span>
              <Button
                size="sm"
                variant="secondary"
                disabled={locked || doc[undo.kind].length >= entryLimit(undo.kind)}
                onClick={undoDelete}
              >
                <Undo2 />
                撤销
              </Button>
            </div>
          )}
        </div>
      )}

      {editingPanel && (
        <EditorPanel
          error={error}
          key={panel + (selection.item ?? '') + mode}
          selectItem={id => choose({ kind: panel, item: id })}
          save={() => save(false, true)}
          addItem={edit}
          removeItem={remove}
          pending={pending}
          conflict={conflict}
          kind={panel}
          doc={doc}
          item={selection.kind === panel ? selection.item : null}
          creating={mode === 'entry'}
          commit={v => change(panel, v)}
          close={back}
          missing={missing}
        />
      )}
      {mode === 'discard' && removal && (
        <Confirm
          title={`删除这条${keyName(selection.kind as ChapterKey)}？`}
          action="删除条目"
          close={back}
          confirm={dropItem}
        >
          将移除「{labelOf(removal)}」，删除后可在 10 秒内撤销。
        </Confirm>
      )}
      {mode === 'remove' && (
        <Confirm title="永久删除这份简历？" close={back} action="永久删除" confirm={erase}>
          草稿、快照和所有分享链接将一起删除，无法恢复。已下载的文件无法撤回。
        </Confirm>
      )}
      {mode === 'reload' && (
        <Confirm title="读取最新版本？" action="读取最新版本" close={back} confirm={reload}>
          最新保存的简历会覆盖本地修改，未保存的内容将丢失。
        </Confirm>
      )}
      {mode === 'picker' && (
        <Popup
          title="选择预览主题"
          description="预览使用当前草稿，仅自己可见。"
          close={() => go(returnTo)}
          footer={
            <>
              <Button variant="outline" onClick={() => go(returnTo)}>
                取消
              </Button>
              <Button onClick={() => showPreview()}>开始预览</Button>
            </>
          }
        >
          {failure}
          <ThemePicker value={choice} change={setChoice} />
        </Popup>
      )}
      {mode === 'create' && (
        <Popup
          title="创建分享链接"
          description={`将分享已保存的第 ${revision} 版。后续编辑不会改变此链接的内容。`}
          close={() => go(returnTo)}
          footer={
            <>
              <Button className="sm:mr-auto" variant="ghost" disabled={pending} onClick={() => showPreview(true)}>
                <Eye />
                预览分享页面
              </Button>
              <Button variant="outline" onClick={() => go(returnTo)}>
                取消
              </Button>
              <Button disabled={pending} onClick={create}>
                <Link2 />
                生成分享链接
              </Button>
            </>
          }
        >
          {failure}
          <fieldset className="contents" disabled={pending}>
            <ThemePicker value={choice} change={setChoice} />
            <div className="grid grid-cols-[100px_1fr] gap-4">
              <Field>
                <FieldLabel>有效期</FieldLabel>
                <Choice
                  value={days}
                  label="有效期"
                  className="w-full"
                  onChange={setDays}
                  items={['1', '7', '30'].map(d => [d, `${d} 天`])}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="note">分享备注</FieldLabel>
                <Input
                  id="note"
                  maxLength={120}
                  placeholder="例如，白屿工作室初试"
                  value={note}
                  onChange={e => setNote(e.target.value)}
                />
              </Field>
            </div>
            <p className="text-xs text-muted-foreground">链接将于 {dateOf(days)}（北京时间）到期。访客看不到备注。</p>
          </fieldset>
        </Popup>
      )}
      {mode === 'result' && result && <Result result={result} close={restore} />}
      {['shares', 'listError'].includes(mode) && (
        <Popup
          title="分享管理"
          description="已发出的链接保留分享时的内容和主题，时间均为北京时间。"
          close={back}
          footer={
            <>
              {!loading && mode !== 'listError' && (total > shares.length || shares.some(r => !r.revokedAt)) && (
                <Button variant="ghost" className="text-destructive sm:mr-auto" onClick={() => go('all')}>
                  全部撤销
                </Button>
              )}
              <Button variant="outline" onClick={back}>
                关闭
              </Button>
            </>
          }
        >
          {failure}
          {loading ? (
            <Spinner />
          ) : mode === 'listError' ? (
            <div className="grid justify-items-center gap-4 py-10 text-sm">
              分享记录暂时无法读取
              <Button variant="outline" onClick={closeShare}>
                <RefreshCw />
                重新读取
              </Button>
            </div>
          ) : shares.length ? (
            <div className="grid gap-4 text-sm">
              <div className="flex items-center justify-between">
                <span>
                  {shares.filter(r => statusOf(r) === '有效').length} 条本页有效，共 {total} 条
                </span>
                <Button size="sm" onClick={() => save(true)} disabled={pending || conflict}>
                  <Plus />
                  新建分享
                </Button>
              </div>
              {shares.map(r => (
                <div key={r.id} className="flex items-center justify-between gap-2 border-t pt-4">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="font-medium break-all">{r.note || '未填写备注'}</b>
                      <Status record={r} />
                      <span className="text-xs text-muted-foreground">
                        第 {r.revision} 版 · {themes[r.theme]}
                      </span>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">
                      {time(r.createdAt)} 创建　{time(r.expiresAt)} 到期
                    </p>
                  </div>
                  {statusOf(r) === '有效' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => {
                        selectShare(r)
                        go('one')
                      }}
                    >
                      撤销
                    </Button>
                  )}
                </div>
              ))}
              {total > sharePageSize && (
                <AdminPagination
                  label="分享分页"
                  page={sharePage}
                  pageSize={sharePageSize}
                  total={total}
                  onPageChange={openShares}
                />
              )}
            </div>
          ) : (
            <div className="grid justify-items-center gap-4 py-10 text-sm">
              <Link2Off />
              还没有分享记录
              <Button disabled={pending} onClick={() => save(true)}>
                创建第一条分享
              </Button>
            </div>
          )}
        </Popup>
      )}
      {['one', 'all'].includes(mode) && (
        <Confirm
          title={mode === 'one' ? '撤销这条分享？' : '撤销全部分享？'}
          action={mode === 'one' ? '确认撤销' : '全部撤销'}
          close={closeShare}
          confirm={revoke}
        >
          {mode === 'one' ? `「${target?.note}」的链接` : '所有页面的分享链接'}和对应的 PDF
          下载都将失效，撤销后无法恢复。
        </Confirm>
      )}
    </>
  )
}
