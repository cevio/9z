'use client'

import { notifySiteSaved, site, siteInfoSchema } from '@9z/home-shared/site'
import { configId, fieldError, type ConfigRecord, type ConfigValue } from '@9z/configs-shared/definition'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Button } from '@9z/ui-shared/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@9z/ui-shared/dropdown-menu'
import { Empty, EmptyHeader, EmptyTitle } from '@9z/ui-shared/empty'
import { FieldGroup } from '@9z/ui-shared/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@9z/ui-shared/select'
import { Separator } from '@9z/ui-shared/separator'
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@9z/ui-shared/sheet'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@9z/ui-shared/sidebar'
import { Spinner } from '@9z/ui-shared/spinner'
import { cn } from 'cn'
import Check from 'lucide-react/icons/check'
import ChevronDown from 'lucide-react/icons/chevron-down'
import List from 'lucide-react/icons/list'
import PanelLeft from 'lucide-react/icons/panel-left'
import RotateCcw from 'lucide-react/icons/rotate-ccw'
import X from 'lucide-react/icons/x'
import { createContext, Fragment, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { ConfigControl } from './config-field.js'
import './settings.css'

type Props = { records: ConfigRecord[]; savePath: string }
const Context = createContext<ReturnType<typeof useSettings> | null>(null)
function useEditor() {
  const value = useContext(Context)
  if (!value) throw new Error('SettingsProvider is required')
  return value
}
function focus(id: string) {
  const field = document.getElementById(id)
  field?.focus({ preventScroll: true })
  field?.scrollIntoView({ block: 'center' })
}
function useSettings({ records, savePath }: Props) {
  const [saved, setSaved] = useState(() => Object.fromEntries(records.map(r => [configId(r.definition), r])))
  const [draft, setDraft] = useState(() => Object.fromEntries(records.map(r => [configId(r.definition), r.values])))
  const [selected, select] = useState(configId(records[0].definition))
  const [query, search] = useState('')
  const [source, filter] = useState('')
  const [show, setShow] = useState(false)
  const [attempt, validate] = useState(false)
  const [notice, message] = useState('')
  const [busy, saving] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const target = useRef('')
  useEffect(() => () => pending.current?.abort(), [])
  const { definition, revision } = saved[selected]
  const current = draft[selected]
  function dirty(id: string) {
    return JSON.stringify(saved[id].values) !== JSON.stringify(draft[id])
  }
  function change(id: string) {
    if (selected !== id) {
      select(id)
      message('')
      validate(false)
      window.scrollTo(0, 0)
    }
    search('')
  }
  function go(id: string, key?: string) {
    target.current = show && key ? `${id}-${key}` : ''
    change(id)
    if (show) setShow(false)
    else if (key) requestAnimationFrame(() => focus(`${id}-${key}`))
  }
  function bySource(next: string) {
    filter(next)
    const first = records.find(r => r.definition.namespace === next)
    change(first && definition.namespace !== next ? configId(first.definition) : selected)
  }
  function edit(key: string, value: ConfigValue) {
    message('')
    setDraft(old => ({ ...old, [selected]: { ...old[selected], [key]: value } }))
  }
  function reset() {
    setDraft(old => ({ ...old, [selected]: saved[selected].values }))
    message('')
    validate(false)
  }
  async function save() {
    const invalid = Object.keys(definition.fields).find(k => fieldError(definition.fields[k], current[k]))
    validate(true)
    message('')
    if (invalid) {
      focus(`${selected}-${invalid}`)
      return
    }
    const controller = new AbortController()
    pending.current = controller
    saving(true)
    try {
      const { namespace, key, definitionRevision } = definition
      const response = await fetch(savePath, {
        method: 'PUT',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ namespace, key, definitionRevision, revision, values: current }),
      })
      const result = await response.json()
      if (!response.ok) {
        message(result.error || '保存失败，请稍后重试。')
        return
      }
      setSaved(old => ({ ...old, [selected]: { definition, revision: result.revision, values: current } }))
      message('已保存')
      if (selected === configId(site)) {
        const info = siteInfoSchema.safeParse(current)
        if (info.success) notifySiteSaved(info.data, result.revision)
      }
    } catch {
      if (!controller.signal.aborted) message('无法确认保存结果，请检查网络。')
    } finally {
      pending.current = null
      saving(false)
    }
  }
  return {
    records,
    dirty,
    selected,
    definition,
    current,
    attempt,
    busy,
    notice,
    source,
    query,
    show,
    setShow,
    search,
    bySource,
    go,
    edit,
    reset,
    save,
    target,
  }
}
export function SettingsProvider({ children, ...props }: Props & { children: ReactNode }) {
  return <Context.Provider value={useSettings(props)}>{children}</Context.Provider>
}
export function SettingsDirectory({ mobile = false }: { mobile?: boolean }) {
  const { open } = useSidebar()
  const { records, dirty, selected, source, query, search, bySource, go, busy } = useEditor()
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<HTMLButtonElement>(null)
  const sources = new Map(records.map(({ definition: d }) => [d.namespace, d.publisher]))
  const term = query.trim().toLowerCase()
  const matches = (v: string) => v.toLowerCase().includes(term)
  const rows = records.flatMap(({ definition: d }) => {
    if (source && source !== d.namespace) return []
    const id = configId(d)
    const direct = [d.publisher, d.title, id].some(matches)
    const key = direct
      ? undefined
      : Object.keys(d.fields).find(k => matches(d.fields[k].label) || matches(d.fields[k].group ?? '') || matches(k))
    return direct || key || matches(d.description) ? [{ id, d, key }] : []
  })
  useEffect(() => {
    if (!query) active.current?.scrollIntoView({ block: 'nearest' })
  }, [query])
  return (
    <Sidebar
      collapsible="none"
      role="navigation"
      aria-label="配置目录"
      className={cn(
        mobile ? 'h-full w-full' : 'sticky top-0 h-svh w-[17rem] shrink-0 border-r lg:w-[18.75rem]',
        !mobile && (open ? 'max-lg:hidden!' : 'max-md:hidden!'),
      )}
    >
      <SidebarHeader className={cn('gap-3 border-b p-4', mobile ? 'pt-3' : open && 'pb-8')}>
        <div className={cn('box-border flex h-7 w-full items-center justify-between gap-2', mobile && 'pr-8')}>
          <span className="text-base font-medium text-foreground">设置</span>
          <Select value={source || '*'} disabled={busy} onValueChange={value => bySource(value === '*' ? '' : value)}>
            <SelectTrigger
              aria-label="筛选来源"
              size="sm"
              className="h-7! max-w-40 border-0 bg-transparent px-1.5 shadow-none"
            >
              <SelectValue>{source ? sources.get(source) : '全部来源'}</SelectValue>
            </SelectTrigger>
            <SelectContent data-ui-theme="control" align="end" className="min-w-36">
              <SelectGroup>
                <SelectItem value="*">全部来源</SelectItem>
                {Array.from(sources, ([id, title]) => (
                  <SelectItem key={id} value={id}>
                    {title}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <div className="relative">
          <SidebarInput
            aria-label="搜索设置"
            placeholder="搜索服务或配置项"
            ref={input}
            className="pr-8"
            value={query}
            onChange={e => search(e.target.value)}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape' && query) {
                e.preventDefault()
                e.stopPropagation()
                search('')
              }
              if (e.key === 'Enter' && term && rows[0] && !busy) go(rows[0].id, rows[0].key)
            }}
          />
          {query && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="清空搜索"
              className="absolute top-1 right-1"
              onClick={() => {
                search('')
                input.current?.focus()
              }}
            >
              <X />
            </Button>
          )}
        </div>
      </SidebarHeader>
      <SidebarContent className="overscroll-contain">
        <SidebarGroup className="p-0">
          <SidebarGroupContent>
            {!rows.length && (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>没有匹配的设置</EmptyTitle>
                </EmptyHeader>
              </Empty>
            )}
            <SidebarMenu className="gap-0">
              {rows.map(({ id, d, key }) => (
                <SidebarMenuItem key={id}>
                  <SidebarMenuButton
                    ref={id === selected ? active : null}
                    disabled={busy}
                    isActive={id === selected}
                    aria-current={id === selected ? 'page' : undefined}
                    aria-label={`${d.publisher} · ${d.title}`}
                    onClick={() => go(id, key)}
                    className="h-auto flex-col items-stretch gap-1.5 rounded-none px-4 py-4 font-normal leading-tight data-[active=true]:font-normal"
                  >
                    <span className="flex w-full items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2 text-[13px] leading-4">
                        <span className="truncate">{d.publisher}</span>
                        {dirty(id) && (
                          <span className="size-1.5 shrink-0 rounded-full bg-site-current" title="未保存" />
                        )}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                        {selected === id && <Check className="size-3.5 text-foreground" />}
                        {Object.keys(d.fields).length} 项
                      </span>
                    </span>
                    <span className="truncate font-medium leading-5">{d.title}</span>
                    <span className="truncate text-xs leading-4 text-muted-foreground">
                      {key ? `匹配「${d.fields[key].label}」` : d.description}
                    </span>
                  </SidebarMenuButton>
                  <Separator />
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  )
}
export function SettingsEditor() {
  const { open } = useSidebar()
  const { definition, selected, current, show, setShow, dirty, save, edit, reset, attempt, notice, busy, target } =
    useEditor()
  const groups = new Map<string, string[]>()
  for (const [key, field] of Object.entries(definition.fields)) {
    const group = field.group ?? ''
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)?.push(key)
  }
  const name = selected === 'home.site' ? '站点设置' : definition.title
  return (
    <div className="@container/settings min-w-0">
      <div className="sticky top-0 z-10 flex min-h-10 items-center justify-between gap-1 border-b border-border bg-background pb-3 pt-1">
        <h2
          className={cn(
            'm-0 min-w-0 truncate text-lg font-semibold tracking-tight',
            open ? 'max-lg:hidden' : 'max-md:hidden',
          )}
        >
          {name}
        </h2>
        <div className={cn('min-w-0 flex-1', open ? 'lg:hidden' : 'md:hidden')}>
          <Sheet open={show} onOpenChange={setShow}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="sm" aria-label="选择配置" className="-ml-2 max-w-full gap-2 px-2">
                <PanelLeft data-icon="inline-start" />
                <span className="truncate">{name}</span>
                <ChevronDown data-icon="inline-end" />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              data-ui-theme="control"
              className="w-[min(92vw,20rem)] gap-0"
              onCloseAutoFocus={e => {
                const id = target.current
                target.current = ''
                if (id) {
                  e.preventDefault()
                  requestAnimationFrame(() => focus(id))
                }
              }}
            >
              <SheetTitle className="sr-only">选择配置</SheetTitle>
              <SheetDescription className="sr-only">按来源或字段查找配置。</SheetDescription>
              <SettingsDirectory mobile />
            </SheetContent>
          </Sheet>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {notice === '已保存' && (
            <span role="status" className="mr-2 text-xs text-muted-foreground">
              {notice}
            </span>
          )}
          {dirty(selected) && (
            <Button
              disabled={busy}
              variant="ghost"
              size="icon-sm"
              title="还原更改"
              aria-label="还原更改"
              onClick={reset}
            >
              <RotateCcw />
            </Button>
          )}
          {groups.size > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" aria-label="分组目录" className="px-2 text-muted-foreground">
                  <List />
                  <span className="@max-[31rem]/settings:hidden">目录</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" data-ui-theme="control">
                <DropdownMenuGroup>
                  {Array.from(groups.keys(), (group, i) => (
                    <DropdownMenuItem key={group} onSelect={() => requestAnimationFrame(() => focus(`section-${i}`))}>
                      {group || '其他'}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button disabled={busy} size="sm" onClick={save} className="gap-0" aria-label="保存更改">
            {busy && <Spinner data-icon="inline-start" />}保存
            <span className="@max-[23rem]/settings:hidden">更改</span>
          </Button>
        </div>
      </div>
      {notice && notice !== '已保存' && (
        <Alert variant="destructive" className="mt-4">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      <div key={selected} inert={busy}>
        {Array.from(groups, ([group, keys], i) => (
          <Fragment key={group}>
            {i > 0 && <Separator />}
            <section className="grid min-w-0 grid-cols-1 items-start gap-5 py-6">
              {(group || groups.size > 1) && (
                <h3
                  id={`section-${i}`}
                  tabIndex={-1}
                  className="m-0 scroll-mt-20 text-base font-semibold tracking-tight outline-none"
                >
                  {group || '其他'}
                </h3>
              )}
              <div className="@container/fields min-w-0">
                <FieldGroup className="grid gap-5 @max-[29rem]/fields:grid-cols-1 @min-[29rem]/fields:grid-cols-2">
                  {keys.map(key => (
                    <ConfigControl
                      key={key}
                      id={`${selected}-${key}`}
                      field={definition.fields[key]}
                      value={current[key]}
                      set={value => edit(key, value)}
                      error={attempt ? fieldError(definition.fields[key], current[key]) : undefined}
                    />
                  ))}
                </FieldGroup>
              </div>
            </section>
          </Fragment>
        ))}
      </div>
    </div>
  )
}
