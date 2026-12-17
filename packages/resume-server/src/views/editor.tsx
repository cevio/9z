'use client'
import type { FormEvent, ReactNode } from 'react'
import type { EntryKind, ChapterKey, Edit, PanelKind, Draft, Entry } from './presentation.js'
import { Alert, AlertTitle } from '@9z/ui-shared/alert'
import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { Checkbox } from '@9z/ui-shared/checkbox'
import { Field, FieldLabel, FieldError, FieldDescription } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { Separator } from '@9z/ui-shared/separator'
import { Switch } from '@9z/ui-shared/switch'
import { Tabs, TabsList, TabsTrigger } from '@9z/ui-shared/tabs'
import { Textarea } from '@9z/ui-shared/textarea'
import { Spinner } from '@9z/ui-shared/spinner'
import { useState, useRef, useId } from 'react'
import Trash2 from 'lucide-react/icons/trash-2'
import Plus from 'lucide-react/icons/plus'
import Pencil from 'lucide-react/icons/pencil'
import GripVertical from 'lucide-react/icons/grip-vertical'
import Save from 'lucide-react/icons/save'
import CircleAlert from 'lucide-react/icons/circle-alert'
import { useSortable } from '@dnd-kit/react/sortable'
import { DatePicker } from './date-picker.js'
import { workModes } from '../protocol/contracts.js'
import { templates, entryLimit, keyName, isEntry, labelOf, dateText, jobText, descriptionOf } from './presentation.js'
import { Choice, Panel, Action, RichText } from './controls.js'
function truncate(value: string, limit: number) {
  return Array.from(value).slice(0, limit).join('')
}

function MarkdownField({
  label,
  value = '',
  onChange,
  limit = 10000,
}: {
  label: string
  value?: string
  onChange: (v: string) => void
  limit?: number
}) {
  const id = useId()
  const [tab, setTab] = useState('编辑')
  const area = useRef<HTMLTextAreaElement>(null)
  const cursor = useRef<[number, number]>([0, 0])
  return (
    <Field>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <Tabs
          value={tab}
          onValueChange={v => {
            if (v === '预览' && area.current) cursor.current = [area.current.selectionStart, area.current.selectionEnd]
            else
              requestAnimationFrame(() => {
                area.current?.focus()
                area.current?.setSelectionRange(...cursor.current)
              })
            setTab(v)
          }}
        >
          <TabsList aria-label={`${label}模式`} className="h-8">
            {['编辑', '预览'].map(v => (
              <TabsTrigger key={v} value={v} className="text-xs">
                {v}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      <Textarea
        id={id}
        ref={area}
        className={tab === '编辑' ? 'min-h-28 resize-y leading-6' : 'hidden'}
        value={value}
        onChange={e => onChange(truncate(e.target.value, limit))}
        placeholder="支持 Markdown"
      />
      {tab === '预览' && (
        <div className="min-h-28 rounded-md border p-3 text-sm leading-6">
          <RichText text={value || '暂无内容'} />
        </div>
      )}
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>Markdown</span>
        <span>
          {Array.from(value).length} / {limit}
        </span>
      </div>
    </Field>
  )
}
export const entryFields = {
  work: ['company', '公司名称'],
  project: ['name', '项目名称'],
  school: ['school', '学校名称'],
  skill: ['name', '技能名称'],
  extra: ['title', '标题'],
}
type Fields = Partial<
  Entry & Omit<Draft['basic'], 'phone' | 'email' | 'wechat'> & Pick<Draft['display'], 'order' | 'hidden'> & Draft['job']
> &
  Partial<Record<'phone' | 'email' | 'wechat', string | boolean>>
type PanelProps = {
  kind: PanelKind
  doc: Draft
  item?: string | null
  creating: boolean
  commit: (v: Fields | Entry[]) => void
  close: () => void
  missing: boolean
  selectItem: (id: string) => void
  addItem: Edit
  removeItem: (kind: EntryKind, id: string) => void
  save: () => void
  pending: boolean
  conflict: boolean
  error: string
}
export function EditorPanel({
  kind,
  doc,
  item,
  creating,
  commit,
  close,
  missing,
  selectItem,
  addItem,
  removeItem,
  save,
  pending,
  conflict,
  error,
}: PanelProps) {
  const multiple = isEntry(kind)
  const current = multiple ? doc[kind].find(v => v.id === item) || doc[kind][0] : doc[kind]
  const editing = multiple && !creating && (current as Entry)
  const adding = multiple && !editing
  const [form, set] = useState<Fields>(adding && multiple ? templates[kind] : current)
  const [errors, warn] = useState<Record<string, string | undefined>>({})
  const [feedback, notify] = useState('')
  const formId = useId()
  const title =
    kind === 'display' ? '显示设置' : (adding ? '新增' : '编辑') + (kind === 'basic' ? '基本信息' : keyName(kind))
  function apply(next: Fields) {
    set(next)
    if (!adding) commit(multiple && editing ? doc[kind].map(v => (v.id === editing.id ? (next as Entry) : v)) : next)
  }
  function update(k: keyof Fields, v: unknown) {
    apply({ ...form, [k]: v })
    warn({ ...errors, [k]: undefined })
    notify('')
  }
  function date(k: 'start' | 'end' | 'date' | 'birthDate' | 'workStartMonth', label: string) {
    const id = formId + k
    return (
      <Field className="min-w-0" data-invalid={!!errors[k]}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <DatePicker
          id={id}
          label={label}
          day={k === 'birthDate'}
          invalid={!!errors[k]}
          value={form[k] ?? ''}
          disabled={k === 'end' && form.current}
          onChange={v => update(k, v)}
        />
        {errors[k] && <FieldError>{errors[k]}</FieldError>}
      </Field>
    )
  }
  function input(k: keyof Fields, label: string, type = 'text', maxLength = 160) {
    const id = formId + k
    const required = multiple && adding && entryFields[kind][0] === k
    return (
      <Field className="min-w-0" data-invalid={!!errors[k]}>
        <FieldLabel htmlFor={id}>
          {label}
          {required && <span className="text-destructive">*</span>}
        </FieldLabel>
        <Input
          id={id}
          type={type}
          maxLength={type === 'text' || type === 'tel' ? undefined : maxLength}
          aria-required={required}
          aria-invalid={!!errors[k]}
          value={String(form[k] || '')}
          placeholder={type === 'url' ? 'https://' : required ? `填写${label}` : undefined}
          onChange={e => update(k, truncate(e.target.value, maxLength))}
        />
        {errors[k] && <FieldError>{errors[k]}</FieldError>}
      </Field>
    )
  }
  const pair = (a: ReactNode, b: ReactNode) => (
    <div className="grid gap-4 sm:grid-cols-2">
      {a}
      {b}
    </div>
  )
  const months = () => (
    <>
      {pair(date('start', '开始月份'), date('end', '结束月份'))}
      <FieldLabel>
        <Checkbox
          checked={!!form.current}
          onCheckedChange={v => {
            apply({ ...form, current: v === true, end: v ? '' : form.end })
            warn({})
          }}
        />
        至今
      </FieldLabel>
    </>
  )
  const md = (k: 'description' | 'contributions' | 'outcome', label: string, limit?: number) => (
    <MarkdownField label={label} value={form[k]} onChange={v => update(k, v)} limit={limit} />
  )
  const fields = {
    basic: () => (
      <>
        {missing && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>请先补全姓名和职业标题</AlertTitle>
          </Alert>
        )}
        {pair(input('name', '姓名 / 称呼'), input('title', '职业标题'))}
        {pair(input('city', '所在城市', 'text', 100), input('homepage', '个人网站', 'url', 2048))}
        {pair(date('birthDate', '生日'), date('workStartMonth', '参加工作时间'))}
        <Separator />
        {pair(input('email', '联系邮箱', 'email', 320), input('phone', '联系电话', 'tel', 80))}
        {pair(input('wechat', '微信', 'text', 100), input('avatarUrl', '头像图片地址', 'url', 2048))}
        <FieldDescription>联系邮箱与账号邮箱相互独立。可在显示设置中选择公开的联系方式。</FieldDescription>
      </>
    ),
    job: () => (
      <>
        {input('role', '目标岗位')}
        {input('cities', '意向城市', 'text', 300)}
        <Field>
          <FieldLabel>工作方式</FieldLabel>
          <Choice
            label="工作方式"
            className="w-full"
            value={form.mode || 'none'}
            onChange={v => update('mode', v === 'none' ? '' : v)}
            items={[
              ['none', '暂不填写'],
              ...Object.values(workModes)
                .filter(Boolean)
                .map(v => [v, v]),
            ]}
          />
        </Field>
        {pair(input('availability', '到岗时间'), input('salary', '期望薪资（选填）'))}
      </>
    ),
    work: () => (
      <>
        {pair(input('company', '公司名称', 'text', 200), input('position', '职位名称'))}
        {months()}
        {md('description', '工作职责与关键成果')}
      </>
    ),
    project: () => (
      <>
        {pair(input('name', '项目名称', 'text', 200), input('role', '担任角色', 'text', 200))}
        {months()}
        {md('description', '项目背景')}
        {md('contributions', '个人贡献')}
        {md('outcome', '项目成果', 5000)}
        {input('url', '项目链接', 'url', 2048)}
      </>
    ),
    school: () => (
      <>
        {input('school', '学校名称', 'text', 200)}
        {pair(input('major', '专业'), input('degree', '学历', 'text', 80))}
        {months()}
      </>
    ),
    skill: () => (
      <>
        {input('name', '技能名称', 'text', 100)}
        {pair(input('category', '分类', 'text', 100), input('level', '熟练程度', 'text', 80))}
      </>
    ),
    extra: () => (
      <>
        {pair(input('title', '标题', 'text', 200), date('date', '日期'))}
        {md('description', '补充说明', 5000)}
        {input('url', '链接', 'url', 2048)}
      </>
    ),
    display: () => (
      <>
        <h3 className="font-medium">公开联系方式</h3>
        {Object.entries({ email: '邮箱', phone: '电话', wechat: '微信' }).map(([k, title]) => (
          <FieldLabel key={k} className="w-full justify-between font-normal has-data-[state=checked]:bg-transparent">
            {title}
            <Switch
              checked={!!form[k as 'email' | 'phone' | 'wechat']}
              onCheckedChange={v => update(k as keyof Fields, v)}
            />
          </FieldLabel>
        ))}
        <Separator />
        <h3 className="font-medium">公开章节</h3>
        {doc.display.order.map(k => (
          <FieldLabel key={k} className="w-full justify-between font-normal has-data-[state=checked]:bg-transparent">
            {keyName(k)}
            <Switch
              checked={!doc.display.hidden.includes(k)}
              onCheckedChange={v =>
                update('hidden', v ? doc.display.hidden.filter(key => key !== k) : [...doc.display.hidden, k])
              }
            />
          </FieldLabel>
        ))}
      </>
    ),
  }
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const issues: Record<string, string> = {}
    if (multiple && adding && !String(form[entryFields[kind][0] as keyof Fields] ?? '').trim())
      issues[entryFields[kind][0]] = `请填写${entryFields[kind][1]}`
    if (form.end && form.start && form.end < form.start) issues.end = '结束月份不能早于开始月份'
    for (const k of ['url', 'homepage', 'avatarUrl'] as const)
      if (form[k] && !/^https?:\/\//i.test(form[k])) issues[k] = '请使用 http 或 https 地址'
    if (Object.keys(issues).length) {
      warn(issues)
      document.getElementById(formId + Object.keys(issues)[0])?.focus()
      return
    }
    const action = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value
    if (!adding || !multiple) {
      if (action === 'save') save()
      else close()
      return
    }
    const next = [{ ...form, id: crypto.randomUUID() }, ...doc[kind]]
    commit(next)
    if (action === 'again' && next.length < entryLimit(kind)) {
      set(templates[kind])
      warn({})
      notify('已添加到本节顶部')
      document.getElementById(formId + entryFields[kind][0])?.focus()
    } else close()
  }
  return (
    <Panel
      title={title}
      description={
        adding
          ? '新条目将排在本章节最上方。'
          : editing
            ? `本节第 ${doc[kind].indexOf(editing) + 1} 条，共 ${doc[kind].length} 条。`
            : kind === 'display'
              ? '仅影响预览和新分享，已有链接保留原内容。'
              : '关闭面板会保留本次修改。'
      }
      close={() => {
        if (!pending) close()
      }}
      footer={
        multiple && adding ? (
          <>
            <Button variant="outline" onClick={close}>
              取消
            </Button>
            <Button
              variant="outline"
              disabled={doc[kind].length + 1 >= entryLimit(kind)}
              form={formId}
              type="submit"
              value="again"
            >
              添加并继续
            </Button>
            <Button form={formId} type="submit">
              添加到顶部
            </Button>
          </>
        ) : (
          <>
            <Button disabled={pending || conflict} variant="outline" form={formId} type="submit" value="save">
              {pending ? <Spinner /> : <Save />}保存草稿
            </Button>
            <Button disabled={pending} form={formId} type="submit">
              完成
            </Button>
          </>
        )
      }
    >
      {multiple && editing && (
        <div className="flex items-center gap-2">
          <Choice
            disabled={pending}
            label={`选择${keyName(kind)}`}
            className="min-w-0 flex-1"
            value={editing.id}
            onChange={selectItem}
            items={doc[kind].map((v, i) => [v.id, `${i + 1}. ${labelOf(v) || '未命名'}`])}
          />
          <Action
            disabled={pending}
            title="删除当前条目"
            onClick={() => removeItem(kind, editing.id)}
            className="text-destructive"
          >
            <Trash2 />
          </Action>
        </div>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertTitle>{error}</AlertTitle>
        </Alert>
      )}
      <form id={formId} onSubmit={submit} inert={pending} className="flex flex-col gap-5">
        {feedback && (
          <p role="status" className="text-emerald-800">
            {feedback}
          </p>
        )}
        {fields[kind]()}
      </form>
      {multiple && editing && (
        <>
          <Button
            variant="outline"
            className="border-dashed"
            disabled={pending || doc[kind].length >= entryLimit(kind)}
            onClick={() => addItem(kind, null, true)}
          >
            <Plus />
            添加{keyName(kind)}
          </Button>
          <p className="text-xs text-muted-foreground">关闭面板会保留本次修改。</p>
        </>
      )}
    </Panel>
  )
}
export function Sortable({
  id,
  index,
  kind,
  title,
  children,
  disabled,
}: {
  id: string
  index: number
  kind: string
  title: string
  children: ReactNode
  disabled: boolean
}) {
  const { ref, handleRef } = useSortable({ id, index, type: kind, group: kind, disabled, accept: [kind] })
  return (
    <div ref={ref} className="relative min-w-0">
      <Button
        variant="ghost"
        size="icon-xs"
        ref={handleRef}
        disabled={disabled}
        aria-label={`拖动排序 ${title}`}
        className="absolute top-0 -left-7 touch-none cursor-grab text-muted-foreground active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </Button>
      {children}
    </div>
  )
}
export function EditableTitle({
  title,
  value,
  commit,
  active,
  activate,
  large,
  disabled,
}: {
  title: string
  value: string
  commit: (v: string) => void
  active: boolean
  activate: (v: boolean) => void
  large: boolean
  disabled: boolean
}) {
  const [input, setInput] = useState('')
  const cls = large ? 'paper-name' : 'text-lg text-muted-foreground'
  return active ? (
    <Input
      autoFocus
      aria-label={title}
      value={input}
      className={`h-auto ${cls}`}
      onChange={e => setInput(truncate(e.target.value, 160))}
      onKeyDown={e => {
        if (!e.nativeEvent.isComposing && e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') activate(false)
      }}
      onBlur={() => {
        commit(input)
        activate(false)
      }}
    />
  ) : (
    <Button
      variant="ghost"
      disabled={disabled}
      aria-label={`编辑${title}`}
      className={`-mx-1 h-auto max-w-full cursor-text rounded px-1 py-0 text-left font-normal whitespace-normal break-all hover:bg-accent/60 ${cls}`}
      onClick={() => {
        setInput(value || '')
        activate(true)
      }}
    >
      {value || `填写${title}`}
    </Button>
  )
}
export function Chapter({
  kind,
  doc,
  edit,
  remove,
  inline,
  blocked,
  summary,
  setSummary,
  accept,
  cancel,
}: {
  kind: ChapterKey
  doc: Draft
  edit: Edit
  remove: (k: EntryKind, id: string) => void
  inline: boolean
  blocked: boolean
  summary: string
  setSummary: (v: string) => void
  accept: () => void
  cancel: () => void
}) {
  const multiple = isEntry(kind),
    list = multiple ? doc[kind] : [],
    title = keyName(kind)
  return (
    <section id={`chapter-${kind}`} className="scroll-mt-48 space-y-3.5 text-sm leading-7 md:scroll-mt-36">
      <div className="flex min-h-6 items-center gap-3">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        {doc.display.hidden.includes(kind) && <Badge variant="secondary">已隐藏</Badge>}
        <Separator className="flex-1" />
        {multiple && (
          <Button
            variant="ghost"
            className="h-7 px-1 text-primary"
            size="sm"
            disabled={blocked || list.length >= entryLimit(kind)}
            aria-label={`添加${title}`}
            onClick={() => edit(kind, null, true)}
          >
            <Plus />
            添加
          </Button>
        )}
        {!inline && (!multiple || list.length > 0) && (
          <Button
            disabled={blocked}
            variant="ghost"
            className="h-7 px-1 text-muted-foreground"
            size="sm"
            aria-label={`编辑${title}`}
            onClick={() => edit(kind)}
          >
            <Pencil className="size-3.5" />
            编辑
          </Button>
        )}
      </div>
      {kind === 'inline' && inline ? (
        <div className="grid gap-3">
          <MarkdownField label="个人简介" value={summary} onChange={setSummary} limit={4000} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={cancel}>
              取消
            </Button>
            <Button size="sm" onClick={accept}>
              完成文字编辑
            </Button>
          </div>
        </div>
      ) : !multiple ? (
        <div className="relative -mx-1 rounded-md px-1 hover:bg-muted/70 [&_a]:relative [&_a]:z-10">
          <Button
            aria-label={`修改${title}正文`}
            variant="ghost"
            className="absolute inset-0 size-full hover:bg-transparent"
            disabled={blocked}
            onClick={() => edit(kind)}
          />
          <RichText text={(kind === 'inline' ? doc.inline : jobText(doc.job)) || `填写${title}`} />
        </div>
      ) : list.length ? (
        list.map((row, index) => (
          <Sortable key={row.id} kind={kind} disabled={blocked} id={row.id} index={index} title={labelOf(row)}>
            <div className="relative -mx-1 grid cursor-pointer gap-1 rounded-md px-1 hover:bg-muted/60 [&_a]:relative [&_a]:z-10">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <h3 className="font-semibold break-all">{labelOf(row) || '未命名'}</h3>
                <span className="text-xs text-muted-foreground tabular-nums">{dateText(row)}</span>
              </div>
              <div className="flex min-w-0 items-end justify-between gap-1">
                <RichText text={descriptionOf(row)} />
                <div className="flex shrink-0 gap-0.5">
                  <Action
                    disabled={blocked}
                    title={`编辑${labelOf(row)}`}
                    className="text-muted-foreground after:absolute after:inset-0"
                    onClick={() => edit(kind, row.id)}
                  >
                    <Pencil className="size-3.5" />
                  </Action>
                  <Action
                    disabled={blocked}
                    title={`删除${labelOf(row)}`}
                    className="relative z-10 text-muted-foreground hover:text-destructive"
                    onClick={() => remove(kind, row.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </Action>
                </div>
              </div>
            </div>
          </Sortable>
        ))
      ) : (
        <Button
          variant="outline"
          disabled={blocked}
          className="w-full border-dashed text-muted-foreground"
          onClick={() => edit(kind, null, true)}
        >
          <Plus />
          添加{title}
        </Button>
      )}
    </section>
  )
}
