import { Button } from '@9z/ui-shared/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupTextarea,
} from '@9z/ui-shared/input-group'
import { cn } from 'cn'
import Check from 'lucide-react/icons/check'
import X from 'lucide-react/icons/x'
import {
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { contentNames, useEditor, type Editable } from './home-editor-state.js'

type Name = 'text' | 'href' | 'src' | 'alt'
type Control = HTMLInputElement | HTMLTextAreaElement
const caption = {
  heading: '标题文本',
  paragraph: '段落文本',
  title: '站点名称',
  footer: '页脚文案',
  link: '链接文字',
  image: '图片地址',
}

export function InlineFields({ block, compact = false }: { block: Editable; compact?: boolean }) {
  const { updateBlock, close, cancel, invalid, session } = useEditor()
  const [showError, show] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const { kind } = block
  const long = kind === 'paragraph' || kind === 'footer'
  const fields: [Name, string, string][] =
    kind === 'image'
      ? [
          ['src', '图片地址', block.src],
          ['alt', '替代文本', block.alt],
        ]
      : kind === 'link'
        ? [
            ['text', '链接文字', block.text],
            ['href', '链接地址', block.href],
          ]
        : [['text', caption[kind], block.text]]
  const pair = fields.length === 2
  const error = showError ? invalid : undefined
  useLayoutEffect(() => {
    const control = root.current?.querySelector<Control>('[data-slot=input],[data-slot=input-group-control]')
    control?.focus({ preventScroll: true })
    control?.select()
    control?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [])

  function finish() {
    if (!invalid) return close()
    show(true)
    root.current?.querySelector<Control>(`[name="${String(invalid.field)}"]`)?.focus()
  }
  function keys(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancel()
    }
    if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && (!long || e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      if (pair && e.target instanceof HTMLInputElement && e.target.name === fields[0][0])
        root.current?.querySelector<Control>(`[name="${fields[1][0]}"]`)?.focus()
      else finish()
    }
  }
  function blur(e: FocusEvent) {
    if (e.currentTarget.contains(e.relatedTarget)) return
    if (!invalid) return close()
    if (session?.adding && !fields.some(([, , value]) => value.trim())) return cancel()
    show(true)
  }
  return (
    <FieldGroup ref={root} className="min-w-0 flex-1 gap-3 py-1" onBlur={blur} onKeyDown={keys}>
      {fields.map(([name, label, value], i) => {
        const bad = error?.field === name
        const id = `home-${name}`
        const attrs = {
          id,
          name,
          value,
          placeholder: name === 'href' ? '站内路径或 https://' : name === 'src' ? 'https://' : label,
          'aria-invalid': bad,
          'aria-describedby': bad ? `${id}-message` : undefined,
          onChange: (e: ChangeEvent<Control>) => updateBlock({ ...block, [name]: e.target.value }),
        }
        return (
          <Field key={name} data-invalid={bad} className="gap-1.5">
            <FieldLabel htmlFor={id} className={pair ? '' : 'sr-only'}>
              {label}
            </FieldLabel>
            {pair && i === 0 ? (
              <Input {...attrs} className="h-10" />
            ) : (
              <InputGroup className="min-h-11">
                {long ? <InputGroupTextarea rows={2} {...attrs} /> : <InputGroupInput {...attrs} />}
                <InputGroupAddon align={long || compact ? 'block-end' : 'inline-end'} className="justify-end gap-1">
                  <InputGroupButton
                    size="icon-sm"
                    title="取消（Esc）"
                    aria-label="取消编辑"
                    onMouseDown={e => e.preventDefault()}
                    onClick={cancel}
                  >
                    <X />
                  </InputGroupButton>
                  <InputGroupButton
                    size="icon-sm"
                    variant="default"
                    title={long ? '完成（Ctrl / ⌘ + Enter）' : '完成（Enter）'}
                    aria-label="完成编辑"
                    onMouseDown={e => e.preventDefault()}
                    onClick={finish}
                  >
                    <Check />
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            )}
            {bad && <FieldError id={`${id}-message`}>{error.message}</FieldError>}
          </Field>
        )
      })}
    </FieldGroup>
  )
}

export function TextEdit({ block, children, className }: { block: Editable; children: ReactNode; className?: string }) {
  const ctx = useEditor()
  if (ctx.session?.block.key === block.key) return <InlineFields block={block} />
  const start = () => ctx.begin(block)
  const label = contentNames[block.kind]
  return (
    <Button
      variant="ghost"
      className={cn('h-auto min-w-0 shrink cursor-text justify-start px-0 py-0 text-left whitespace-normal', className)}
      aria-description={`双击编辑${label}`}
      aria-label={`编辑${label}`}
      onDoubleClick={start}
      onClick={e => {
        if (
          e.detail === 0 ||
          ('pointerType' in e.nativeEvent && e.nativeEvent.pointerType === 'touch') ||
          matchMedia('(pointer: coarse)').matches
        )
          start()
      }}
    >
      {children}
    </Button>
  )
}
