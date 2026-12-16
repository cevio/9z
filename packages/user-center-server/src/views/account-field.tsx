'use client'

import { Field, FieldDescription, FieldLabel, FieldError } from '@9z/ui-shared/field'
import { type ComponentProps, type ReactNode, useEffect, useState, useRef } from 'react'
import { Input } from '@9z/ui-shared/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@9z/ui-shared/input-group'
import Eye from 'lucide-react/icons/eye'
import EyeOff from 'lucide-react/icons/eye-off'

export type FieldProps = {
  id: string
  label: string
  action?: ReactNode
  error?: string
  note?: string
}

export type InputProps = FieldProps &
  Omit<ComponentProps<'input'>, 'id' | 'name'> & {
    name: string
    reveal?: boolean
  }

export function AccountField({ id, label, action, error, note, children }: FieldProps & { children: ReactNode }) {
  return (
    <Field data-invalid={error ? true : undefined}>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {action}
      </div>
      {children}
      <FieldError id={`${id}-error`}>{error}</FieldError>
      {note && (
        <FieldDescription id={`${id}-note`} role="status">
          {note}
        </FieldDescription>
      )}
    </Field>
  )
}

function usePasswordVisibility(password: boolean) {
  const [visible, setVisible] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const field = input.current
    if (!password || !field) return

    const clearPassword = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      field.value = ''
      field.type = 'password'
      setVisible(false)
    }

    window.addEventListener('pagehide', clearPassword)
    window.addEventListener('pageshow', clearPassword)
    return () => {
      window.removeEventListener('pagehide', clearPassword)
      window.removeEventListener('pageshow', clearPassword)
    }
  }, [password])

  return { input, visible, toggle: () => setVisible(value => !value) }
}

export function InputField({ id, name, label, action, error, note, reveal, type, ref, ...inputProps }: InputProps) {
  const password = type === 'password'
  const { input, visible, toggle } = usePasswordVisibility(password)
  const description = [error && `${id}-error`, note && `${id}-note`].filter(Boolean).join(' ')
  const control = {
    ...inputProps,
    id,
    name,
    type: password && visible ? 'text' : type,
    ref: password ? input : ref,
    'aria-describedby': description || undefined,
    'aria-invalid': error ? true : undefined,
  }
  const VisibilityIcon = visible ? EyeOff : Eye

  return (
    <AccountField id={id} label={label} action={action} error={error} note={note}>
      {reveal ? (
        <InputGroup>
          <InputGroupInput {...control} />
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              type="button"
              size="icon-sm"
              aria-label={`显示${label}`}
              aria-controls={id}
              aria-pressed={visible}
              onClick={toggle}
            >
              <VisibilityIcon data-icon="inline-start" aria-hidden="true" />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      ) : (
        <Input {...control} />
      )}
    </AccountField>
  )
}
