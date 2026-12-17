'use client'
import { Button } from '@9z/ui-shared/button'
import { Field, FieldLabel, FieldGroup, FieldDescription, FieldError, FieldSet, FieldLegend } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { Textarea } from '@9z/ui-shared/textarea'
import { Switch } from '@9z/ui-shared/switch'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Sheet, SheetContent, SheetTitle, SheetHeader, SheetFooter, SheetDescription } from '@9z/ui-shared/sheet'
import { Separator } from '@9z/ui-shared/separator'
import { useState, useId, type FormEvent } from 'react'
import ArrowUp from 'lucide-react/icons/arrow-up'
import ArrowDown from 'lucide-react/icons/arrow-down'
import Plus from 'lucide-react/icons/plus'
import LockKeyhole from 'lucide-react/icons/lock-keyhole'
import Trash2 from 'lucide-react/icons/trash-2'
import type { LucideIcon } from 'lucide-react'
import { pages as names, projectPath, type Menu } from '../protocol/routes.js'
import {
  createProjectInputSchema,
  createCategoryInputSchema,
  createResourceInputSchema,
  definedChanges,
  type ResourceCategory,
  type ResourceEntry,
} from '../protocol/schema.js'
import type { Row, Group } from '../protocol/views.js'
import { Pick, Confirm } from './controls.js'
import { request, message } from './request.js'
type Errors = Record<string, string>
function SmallButton({
  title,
  icon: Icon,
  action,
  disabled = false,
}: {
  title: string
  icon: LucideIcon
  disabled?: boolean
  action: () => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={title}
      title={title}
      onClick={action}
      disabled={disabled}
      className="max-sm:size-11"
    >
      <Icon />
    </Button>
  )
}
function Txt({
  name,
  value,
  change,
  required = false,
  hint = '',
  error = '',
  multi = false,
  max = 80,
  type = 'text',
  ...attrs
}: {
  name: string
  value?: string | number | null
  change: (value: string) => void
  required?: boolean
  hint?: string
  error?: string
  multi?: boolean
  max?: number
  type?: string
  rows?: number
  min?: number
  placeholder?: string
}) {
  const id = useId(),
    Comp = multi ? Textarea : Input
  return (
    <Field className="gap-1.5" data-invalid={!!error || undefined}>
      <FieldLabel htmlFor={id}>{name}</FieldLabel>
      <Comp
        id={id}
        {...(!multi && { type })}
        maxLength={max}
        required={required}
        value={value ?? ''}
        aria-invalid={!!error || undefined}
        aria-describedby={error || hint ? `${id}help` : undefined}
        onChange={e => change(e.target.value)}
        {...attrs}
      />
      {error ? (
        <FieldError id={`${id}help`}>{error}</FieldError>
      ) : (
        hint && (
          <FieldDescription className="m-0 wrap-anywhere" id={`${id}help`}>
            {hint}
          </FieldDescription>
        )
      )}
    </Field>
  )
}
const emptyLink = () => ({ label: '', url: '', description: '' })
function Links({
  value,
  update,
  errors,
}: {
  value: ResourceEntry['links']
  update: (value: ResourceEntry['links']) => void
  errors: Errors
}) {
  const [keys, setKeys] = useState(() => value.map(() => crypto.randomUUID()))
  function shift(i: number, step: number) {
    const next = [...keys]
    next.splice(i + step, 0, next.splice(i, 1)[0])
    setKeys(next)
    const copy = [...value]
    const item = copy.splice(i, 1)[0]
    copy.splice(i + step, 0, item)
    update(copy)
  }
  return (
    <FieldSet className="gap-3">
      <FieldLegend className="mb-0">
        资源入口 <span className="text-sm font-normal text-muted-foreground">{value.length} / 8</span>
      </FieldLegend>
      {value.map((link, i) => {
        function set(key: string, str: string) {
          update(value.map((row, j) => (i === j ? { ...row, [key]: str } : row)))
        }
        return (
          <FieldGroup key={keys[i]} className="gap-3 rounded-lg border border-border p-3">
            <div className="flex items-center gap-1">
              <span className="mr-auto text-sm font-medium">{i === 0 ? '主入口' : `入口 ${i + 1}`}</span>
              <SmallButton title={`上移入口 ${i + 1}`} icon={ArrowUp} disabled={!i} action={() => shift(i, -1)} />
              <SmallButton
                title={`下移入口 ${i + 1}`}
                icon={ArrowDown}
                disabled={i === value.length - 1}
                action={() => shift(i, 1)}
              />
              <SmallButton
                title={`删除入口 ${i + 1}`}
                icon={Trash2}
                disabled={value.length === 1}
                action={() => {
                  setKeys(keys.filter((_, j) => i !== j))
                  update(value.filter((_, j) => i !== j))
                }}
              />
            </div>
            <Txt
              name="入口名称"
              max={40}
              required
              value={link.label}
              error={errors[`label${i}`]}
              change={s => set('label', s)}
            />
            <Txt
              name="入口地址"
              max={2048}
              required
              value={link.url}
              error={errors[`url${i}`]}
              placeholder="https://"
              change={s => set('url', s)}
            />
            <Txt
              name="入口说明"
              max={160}
              error={errors[`description${i}`]}
              value={link.description}
              change={s => set('description', s)}
            />
          </FieldGroup>
        )
      })}
      <Button
        type="button"
        variant="outline"
        disabled={value.length === 8}
        onClick={() => {
          setKeys([...keys, crypto.randomUUID()])
          update([...value, emptyLink()])
        }}
      >
        <Plus data-icon="inline-start" />
        添加入口
      </Button>
    </FieldSet>
  )
}

type FormProps = {
  kind: Menu
  row?: Row
  group?: Group
  categories: ResourceCategory[]
  categoryId?: string
  readonly: boolean
  canEnable: boolean
  close: () => void
}
const schemas = {
  groups: createProjectInputSchema,
  categories: createCategoryInputSchema,
  entries: createResourceInputSchema,
}
export function Editor({ kind, row, group, categories, categoryId, readonly, canEnable, close }: FormProps) {
  const creating = !row
  const initial = {
    name: '',
    slug: '',
    title: '',
    description: '',
    themeColor: '#28737f',
    supportsImages: true,
    sortOrder: 0 as string | number,
    previewLimit: 6 as string | number,
    headline: null as string | null,
    actionLabel: null as string | null,
    links: [emptyLink()] as ResourceEntry['links'],
    coverUrl: null as string | null,
    badge: null as string | null,
    categoryId: categoryId ?? categories[0]?.id,
    enabled: canEnable,
    ...row,
  }
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<Errors>({})
  const [confirm, setConfirm] = useState<Record<string, unknown>>()
  const [unsaved, setUnsaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [savedId, setSavedId] = useState<string>()
  const changes = JSON.stringify(values) !== JSON.stringify(initial)
  const key = kind === 'entries' ? 'title' : 'name'
  const title = (readonly ? '查看' : creating ? (kind === 'groups' ? '新建' : '新增') : '编辑') + names[kind]
  function put(field: string, v: unknown) {
    if (readonly) return
    setValues({ ...values, [field]: v })
    setErrors({})
  }
  function leave() {
    if (busy) return
    if (changes && !savedId) setUnsaved(true)
    else close()
  }
  const ref = kind === 'groups' ? {} : { projectId: group?.id }
  async function verify(id: string) {
    try {
      await request(`${kind}/read`, { ...ref, id })
      window.location.reload()
    } catch (error) {
      setErrors({ submit: `已保存，但未能回读。请重新读取核对。 ${message(error)}` })
      setBusy(false)
    }
  }
  async function save(fields: Record<string, unknown>) {
    if (busy) return
    setBusy(true)
    try {
      const saved = await request<Row>(`${kind}/${creating ? 'create' : 'update'}`, {
        ...ref,
        ...(row && { id: row.id }),
        ...fields,
      })
      setSavedId(saved.id)
      await verify(saved.id)
    } catch (error) {
      setErrors({ submit: message(error) })
      setBusy(false)
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (readonly || busy) return
    if (savedId) {
      setBusy(true)
      return void verify(savedId)
    }
    const {
      name,
      slug,
      description,
      enabled,
      headline,
      actionLabel,
      themeColor,
      supportsImages,
      title: entryTitle,
      coverUrl,
      badge,
      categoryId,
      links,
    } = values
    const common = { description, enabled, sortOrder: values.sortOrder === '' ? null : Number(values.sortOrder) }
    const input =
      kind === 'groups'
        ? {
            ...common,
            name,
            slug,
            headline: headline || null,
            actionLabel: actionLabel || null,
            themeColor,
            supportsImages,
            previewLimit: Number(values.previewLimit),
          }
        : kind === 'categories'
          ? { ...common, name, slug, projectId: group?.id }
          : {
              ...common,
              title: entryTitle,
              projectId: group?.id,
              categoryId,
              coverUrl: coverUrl || null,
              badge: badge || null,
              links,
            }
    const parsed = schemas[kind].safeParse(input)
    if (!parsed.success) {
      const issues: Errors = {}
      for (const issue of parsed.error.issues) {
        const [key, index, field] = issue.path
        const path = key === 'links' ? String(field) + String(index) : String(key)
        issues[path] =
          key === 'slug'
            ? '仅限小写字母、数字和单连字符。'
            : key === 'coverUrl' || field === 'url'
              ? '请使用不含账号密码的 HTTP(S) 地址。'
              : key === 'themeColor'
                ? '请填写 # 和六位十六进制颜色。'
                : key === 'sortOrder'
                  ? '排序必须是正负一百万以内的整数。'
                  : key === 'previewLimit'
                    ? '请填写 1 到 12 的整数。'
                    : '请检查必填内容和长度。'
      }
      setErrors(issues)
      requestAnimationFrame(() => document.querySelector<HTMLElement>('#edit [aria-invalid=true]')?.focus())
      return
    }
    const fields = Object.fromEntries(
      Object.entries(definedChanges(parsed.data)).filter(
        ([name, value]) =>
          !row ||
          (Reflect.get(values, name) !== Reflect.get(initial, name) &&
            JSON.stringify(Reflect.get(row, name)) !== JSON.stringify(value)),
      ),
    )
    if (!Object.keys(fields).length) {
      setErrors({ submit: '请先修改内容。' })
      return
    }
    if (row && ('slug' in fields || 'supportsImages' in fields || 'enabled' in fields || 'links' in fields)) {
      setConfirm(fields)
      return
    }
    void save(fields)
  }
  const attr = (
    key:
      | 'title'
      | 'name'
      | 'slug'
      | 'description'
      | 'themeColor'
      | 'headline'
      | 'actionLabel'
      | 'badge'
      | 'coverUrl'
      | 'previewLimit'
      | 'sortOrder',
  ) => ({ value: values[key], change: (s: string) => put(key, s), error: errors[key] })
  return (
    <Sheet open onOpenChange={v => !v && leave()}>
      <SheetContent className="w-full gap-0 sm:max-w-[530px]" data-ui-theme="control">
        <SheetHeader className="px-6 py-5 pr-12 wrap-anywhere">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>
            {kind === 'groups'
              ? creating
                ? '创建后可添加分类和分配成员权限。'
                : '更改展示设置将影响整个大组。'
              : group && `${group.name} · ${projectPath(group.slug)}`}
          </SheetDescription>
        </SheetHeader>
        <Separator />
        <form id="edit" noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5 sm:p-6">
            {readonly && (
              <Alert>
                <LockKeyhole />
                <AlertDescription>
                  {row?.enabled && !canEnable
                    ? '当前为只读。修改已启用内容还需本组的启停权限。'
                    : '当前为只读，未获得本组相应的编辑权限。'}
                </AlertDescription>
              </Alert>
            )}
            <FieldSet disabled={readonly || busy || !!savedId} className="gap-5">
              {kind === 'entries' && (
                <Field className="gap-1.5">
                  <FieldLabel>所属分类</FieldLabel>
                  <Pick
                    label="所属分类"
                    options={categories}
                    value={values.categoryId ?? ''}
                    onChange={v => put('categoryId', v)}
                    wide
                  />
                </Field>
              )}
              <Txt
                name={kind === 'entries' ? '资源标题' : `${names[kind]}名称`}
                max={kind === 'entries' ? 160 : 80}
                required
                {...attr(key)}
              />
              {kind !== 'entries' && (
                <Txt
                  name="路径标识"
                  required
                  {...attr('slug')}
                  placeholder={kind === 'groups' ? 'edu' : 'science'}
                  hint={`${projectPath(kind === 'groups' ? '' : (group?.slug ?? ''))}${kind === 'groups' ? '' : '/'}${values.slug || '…'}`}
                />
              )}
              <Txt name="说明" multi rows={2} max={1000} {...attr('description')} />
              {kind === 'groups' && (
                <>
                  <Separator />
                  <div className="grid grid-cols-2 gap-4">
                    <Field className="gap-1.5">
                      <FieldLabel>展示模式</FieldLabel>
                      <Pick
                        label="展示模式"
                        value={values.supportsImages ? 'image' : 'text'}
                        options={[
                          { id: 'image', name: '海报模式' },
                          { id: 'text', name: '文字模式' },
                        ]}
                        onChange={s => put('supportsImages', s === 'image')}
                        wide
                      />
                    </Field>
                    <Txt name="主题色" required placeholder="#28737f" {...attr('themeColor')} max={7} />
                  </div>
                  <Txt name="横幅标题" placeholder="好资源，慢慢挑。" {...attr('headline')} max={100} />
                  <Txt name="横幅按钮" placeholder="去看看" {...attr('actionLabel')} max={20} />
                </>
              )}
              {kind === 'entries' && (
                <>
                  <Txt name="角标" {...attr('badge')} max={32} />
                  <Txt
                    name="封面地址"
                    {...attr('coverUrl')}
                    max={2048}
                    placeholder="https://"
                    hint={group?.supportsImages ? '支持 HTTP(S) 图片地址。' : '文字模式保留原封面地址。'}
                  />
                </>
              )}
              <div className="grid grid-cols-2 gap-4">
                {kind === 'groups' && (
                  <Txt name="每类预览数" type="number" min={1} max={12} {...attr('previewLimit')} />
                )}
                <Txt name="排序" type="number" {...attr('sortOrder')} />
              </div>
              <Field orientation="horizontal">
                <Switch
                  id="status"
                  disabled={readonly || !canEnable}
                  checked={values.enabled}
                  onCheckedChange={v => put('enabled', v)}
                />
                <FieldLabel htmlFor="status">启用</FieldLabel>
              </Field>
              {!readonly && !canEnable && (
                <FieldDescription className="m-0">可保存停用内容。请有启停权限的成员确认后启用。</FieldDescription>
              )}
              {kind === 'entries' && <Links value={values.links} errors={errors} update={v => put('links', v)} />}
            </FieldSet>
          </div>
          <Separator />
          {errors.submit && (
            <Alert variant="destructive">
              <AlertDescription>{errors.submit}</AlertDescription>
            </Alert>
          )}
          <SheetFooter className="flex-row items-center justify-end px-5 py-4">
            {!readonly && !savedId && values.enabled && (
              <span className="mr-auto text-xs text-muted-foreground">保存后立即生效</span>
            )}
            <Button type="button" variant="outline" disabled={busy} onClick={leave}>
              {readonly || savedId ? '关闭' : '取消'}
            </Button>
            {!readonly && (
              <Button type="submit" disabled={busy || (!changes && !creating)}>
                {savedId ? '重新读取' : creating ? '确认创建' : '保存更改'}
              </Button>
            )}
          </SheetFooter>
        </form>
        {confirm && (
          <Confirm
            title="确认保存更改？"
            text={[
              'slug' in confirm ? '旧分享地址将失效。' : '',
              'supportsImages' in confirm ? '此大组全部资源将切换展示方式，已有封面地址保留。' : '',
              'enabled' in confirm
                ? values.enabled
                  ? '将立即启用。'
                  : '停用后前台隐藏本项及下级内容，子项自身状态保留。'
                : '',
              'links' in confirm ? '将按表单顺序替换全部入口，第一项为主入口。' : '',
            ].join('')}
            accept="确认修改"
            danger={false}
            close={() => setConfirm(undefined)}
            run={() => void save(confirm)}
          />
        )}
        {unsaved && (
          <Confirm
            title="放弃未保存的修改？"
            text="关闭后将丢失本次编辑内容。"
            accept="放弃更改"
            close={() => setUnsaved(false)}
            run={close}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}
