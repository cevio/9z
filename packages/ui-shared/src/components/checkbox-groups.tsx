'use client'

import ChevronDown from 'lucide-react/icons/chevron-down'
import type { ReactNode } from 'react'
import { Checkbox } from './checkbox.js'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible.js'
import { Field, FieldDescription, FieldGroup, FieldLabel } from './field.js'

export interface CheckboxGroup {
  id: string
  label: string
  items: { id: string; label: string; description?: ReactNode }[]
}

interface Props {
  groups: CheckboxGroup[]
  value: string[]
  onChange: (value: string[]) => void
  disabled?: boolean
}

export function CheckboxGroups({ groups, value, onChange, disabled }: Props) {
  const selected = new Set(value)
  const all = groups.flatMap(group => group.items)
  function toggle(ids: string[], checked: boolean) {
    const next = new Set(selected)
    for (const id of ids) {
      if (checked) next.add(id)
      else next.delete(id)
    }
    onChange([...next])
  }
  function bulk(label: string, items: CheckboxGroup['items']) {
    const count = items.filter(item => selected.has(item.id)).length
    return (
      <FieldLabel className="min-w-0 wrap-anywhere">
        <Checkbox
          checked={count > 0 && count < items.length ? 'indeterminate' : count > 0}
          disabled={disabled || !items.length}
          onCheckedChange={checked =>
            toggle(
              items.map(item => item.id),
              checked === true,
            )
          }
        />
        {label}
        <span className="text-muted-foreground tabular-nums">
          {count}/{items.length}
        </span>
      </FieldLabel>
    )
  }
  return (
    <FieldGroup className="gap-3">
      {bulk('全选', all)}
      {groups.map(group => (
        <Collapsible key={group.id} defaultOpen className="border-t border-border pt-2">
          <div className="flex items-center justify-between gap-2">
            {bulk(group.label, group.items)}
            <CollapsibleTrigger
              type="button"
              aria-label={`展开或收起${group.label}`}
              className="flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-expanded:rotate-180"
            >
              <ChevronDown className="size-4" aria-hidden="true" />
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent>
            <FieldGroup className="box-border gap-3 pt-2 pl-6">
              {group.items.map(item => (
                <Field key={item.id} className="gap-1">
                  <FieldLabel className="wrap-anywhere">
                    <Checkbox
                      disabled={disabled}
                      checked={selected.has(item.id)}
                      onCheckedChange={checked => toggle([item.id], checked === true)}
                    />
                    {item.label}
                  </FieldLabel>
                  {item.description && (
                    <FieldDescription className="m-0 box-border pl-6 wrap-anywhere">
                      {item.description}
                    </FieldDescription>
                  )}
                </Field>
              ))}
            </FieldGroup>
          </CollapsibleContent>
        </Collapsible>
      ))}
    </FieldGroup>
  )
}
