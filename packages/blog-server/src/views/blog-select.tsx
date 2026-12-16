'use client'

import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@9z/ui-shared/select'
import { useState, type ComponentProps, type ReactNode } from 'react'

export const commentOrders = { desc: '最新在前', asc: '最早在前' }
export const positions = { null: '不展示', navigation: '导航', sidebar: '侧栏', both: '导航和侧栏' }

export function categoryOptions(categories: readonly { id: string; name: string }[]) {
  return Object.fromEntries(categories.map(({ id, name }) => [id, name]))
}

type Props = Pick<
  ComponentProps<typeof Select>,
  'name' | 'value' | 'defaultValue' | 'required' | 'disabled' | 'onValueChange'
> & {
  id?: string
  label?: string
  emptyLabel?: string
  display?: (value: string, label: string) => ReactNode
  size?: ComponentProps<typeof SelectTrigger>['size']
  className?: string
  options: Record<string, string>
}

export function BlogSelect({
  id,
  label,
  className,
  size,
  options,
  emptyLabel,
  display,
  value,
  defaultValue,
  onValueChange,
  ...props
}: Props) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const [localValue, setLocalValue] = useState(defaultValue)
  const selected = value ?? localValue ?? ''
  return (
    <div className="contents" ref={setContainer}>
      <Select
        {...props}
        value={selected}
        onValueChange={next => {
          if (value === undefined) setLocalValue(next)
          onValueChange?.(next)
        }}
      >
        <SelectTrigger id={id} size={size} className={className} aria-label={label}>
          <SelectValue placeholder={emptyLabel && display ? display('', emptyLabel) : emptyLabel}>
            {display && selected ? display(selected, options[selected]) : options[selected]}
          </SelectValue>
        </SelectTrigger>
        <SelectContent container={container}>
          <SelectGroup>
            {emptyLabel && <SelectItem value="">{emptyLabel}</SelectItem>}
            {Object.entries(options).map(([key, text]) => (
              <SelectItem key={key} value={key}>
                {text}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  )
}
