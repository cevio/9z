import type { ConfigField, ConfigValue } from '@9z/configs-shared/definition'
import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@9z/ui-shared/dropdown-menu'
import { Field, FieldDescription, FieldError, FieldLabel } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { InputGroup, InputGroupInput } from '@9z/ui-shared/input-group'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@9z/ui-shared/select'
import { Switch } from '@9z/ui-shared/switch'
import { Textarea } from '@9z/ui-shared/textarea'
import { cn } from 'cn'
import ArrowDown from 'lucide-react/icons/arrow-down'
import ArrowUp from 'lucide-react/icons/arrow-up'
import Ellipsis from 'lucide-react/icons/ellipsis'
import Plus from 'lucide-react/icons/plus'
import X from 'lucide-react/icons/x'
import { useState } from 'react'

type EditProps<T> = { id: string; value: T; set: (value: T) => void }
function Tags({ value, set, id }: EditProps<string[]>) {
  const [text, edit] = useState('')
  function commit() {
    set([
      ...new Set([
        ...value,
        ...text
          .split(/[,，]/u)
          .map(x => x.trim())
          .filter(Boolean),
      ]),
    ])
    edit('')
  }
  return (
    <InputGroup className="h-auto min-h-9 flex-wrap gap-1.5 p-1.5">
      {value.map(item => (
        <Badge key={item} variant="secondary" className="max-w-full gap-1 pr-0.5">
          <span className="truncate" title={item}>
            {item}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`移除${item}`}
            onClick={() => set(value.filter(other => other !== item))}
          >
            <X />
          </Button>
        </Badge>
      ))}
      <InputGroupInput
        id={id}
        placeholder="输入后按回车"
        value={text}
        onChange={e => edit(e.target.value)}
        className="h-6 min-w-28 px-1"
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            commit()
          }
        }}
        onBlur={() => text.trim() && commit()}
      />
    </InputGroup>
  )
}
type Link = { title: string; url: string }
function Links({ value, set, id, label }: EditProps<Link[]> & { label: string }) {
  function move(i: number, dir: number) {
    const a = value.slice()
    ;[a[i], a[i + dir]] = [a[i + dir], a[i]]
    set(a)
  }
  return (
    <div className="flex flex-col gap-3">
      {value.map((link, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: Each controlled pair edits a fixed list position.
        <div key={`${id}-slot-${i}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] items-center gap-1.5">
          {(['title', 'url'] as const).map(key => (
            <Input
              key={key}
              aria-label={label + (key === 'url' ? '地址' : '名称') + (i + 1)}
              id={i === 0 && key === 'title' ? id : undefined}
              value={link[key]}
              placeholder={key === 'url' ? 'https://' : '名称'}
              onChange={e => set(value.map((v, a) => (i === a ? { ...v, [key]: e.target.value } : v)))}
            />
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`${label}操作${i + 1}`}>
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent data-ui-theme="control" align="end">
              <DropdownMenuGroup>
                <DropdownMenuItem disabled={!i} onSelect={() => move(i, -1)}>
                  <ArrowUp />
                  上移
                </DropdownMenuItem>
                <DropdownMenuItem disabled={i === value.length - 1} onSelect={() => move(i, 1)}>
                  <ArrowDown />
                  下移
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => set(value.filter((_, j) => i !== j))}>
                  <X />
                  移除
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ))}
      <Button
        size="sm"
        variant="outline"
        id={value.length ? undefined : id}
        className="self-start"
        onClick={() => set([...value, { title: '', url: '' }])}
      >
        <Plus data-icon="inline-start" />
        添加链接
      </Button>
    </div>
  )
}
export function ConfigControl({
  id,
  field: f,
  value,
  set,
  error,
}: EditProps<ConfigValue> & { field: ConfigField; error?: string }) {
  const compact = f.full && (f.kind === 'integer' || f.kind === 'boolean' || f.kind === 'choice')
  const base = { id, 'aria-invalid': !!error, 'aria-describedby': error ? `${id}-error` : undefined }
  function control() {
    switch (f.kind) {
      case 'boolean':
        return <Switch {...base} checked={value === true} onCheckedChange={set} />
      case 'choice':
      case 'integer':
        return (
          <Select value={String(value)} onValueChange={v => set(f.kind === 'integer' ? Number(v) : v)}>
            <SelectTrigger
              {...base}
              aria-label={f.label}
              className={compact ? 'w-37 justify-between @min-[29rem]/fields:w-48' : 'w-full'}
            >
              <SelectValue>{String(value)}</SelectValue>
            </SelectTrigger>
            <SelectContent data-ui-theme="control">
              <SelectGroup>
                {f.options.map(x => (
                  <SelectItem key={x} value={String(x)}>
                    {x}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )
      case 'tags':
        return <Tags id={id} value={value as string[]} set={set} />
      case 'links':
        return <Links id={id} label={f.label} value={value as Link[]} set={set} />
      case 'text':
        return f.format === 'textarea' ? (
          <Textarea
            {...base}
            value={String(value)}
            onChange={e => set(e.target.value)}
            rows={3}
            className="min-h-20 resize-y"
          />
        ) : (
          <Input
            {...base}
            autoComplete="off"
            value={String(value)}
            onChange={e => set(e.target.value)}
            placeholder={
              f.format === 'url'
                ? 'https://'
                : f.format === 'link'
                  ? '/ 或 https://'
                  : f.format === 'date'
                    ? 'YYYY-MM-DD'
                    : undefined
            }
          />
        )
    }
  }
  return (
    <Field
      orientation={compact ? 'horizontal' : 'vertical'}
      className={cn('min-w-0 gap-2', f.full && 'col-span-full', compact && 'min-h-9 justify-between')}
      data-invalid={!!error}
    >
      <FieldLabel htmlFor={id} className="leading-5">
        {f.label}
      </FieldLabel>
      {control()}
      {f.hint && <FieldDescription>{f.hint}</FieldDescription>}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  )
}
