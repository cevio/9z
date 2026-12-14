import { homeContentSchema, homeLayoutSchema, type HomeContent } from '@9z/home-shared/home-layout'
import { Button } from '@9z/ui-shared/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { Textarea } from '@9z/ui-shared/textarea'
import { type FormEvent, useState } from 'react'

export const contentNames = {
  heading: '标题',
  paragraph: '段落',
  image: '图片',
  link: '链接',
  title: '站点名称',
  footer: '页脚',
}
export type EditableContent = HomeContent | { kind: 'title'; text: string } | { kind: 'footer'; text: string }

type Props = { initial: EditableContent; apply: (content: EditableContent) => void; cancel: () => void }

export function HomeBlockForm({ initial, apply, cancel }: Props) {
  const [error, setError] = useState<{ field: string; message: string }>()
  const { kind } = initial

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    if (kind === 'title' || kind === 'footer') {
      const value = homeLayoutSchema.shape[kind].safeParse(fields.text)
      if (!value.success) return setError({ field: 'text', message: value.error.issues[0].message })
      apply({ kind, text: value.data })
      return
    }
    const value = homeContentSchema.safeParse({ ...fields, kind })
    if (!value.success) {
      const issue = value.error.issues[0]
      setError({ field: String(issue.path[0]), message: issue.message })
      return
    }
    apply(value.data)
  }

  function field(name: string, label: string, value: string, long = false, placeholder?: string) {
    const id = `home-${name}`
    const invalid = error?.field === name
    const props = {
      id,
      name,
      defaultValue: value,
      placeholder,
      'aria-invalid': invalid,
      'aria-describedby': invalid ? `${id}-error` : undefined,
      className: 'box-border min-h-11',
      onChange: () => {
        if (invalid) setError(undefined)
      },
    }
    return (
      <Field data-invalid={invalid}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {long ? <Textarea {...props} rows={5} /> : <Input {...props} />}
        {invalid && <FieldError id={`${id}-error`}>{error.message}</FieldError>}
      </Field>
    )
  }
  return (
    <form className="flex flex-col gap-6" onSubmit={submit}>
      <FieldGroup>
        {kind === 'heading' && field('text', '标题文本', initial.text)}
        {kind === 'paragraph' && field('text', '段落文本', initial.text, true)}
        {kind === 'title' && field('text', '站点名称', initial.text)}
        {kind === 'footer' && field('text', '页脚文案', initial.text, true)}
        {kind === 'image' && (
          <>
            {field('src', '图片地址', initial.src, false, 'https://')}
            {field('alt', '替代文本', initial.alt, false, '描述图片内容')}
          </>
        )}
        {kind === 'link' && (
          <>
            {field('text', '链接文字', initial.text)}
            {field('href', '链接地址', initial.href, false, '站内路径或 https://')}
          </>
        )}
      </FieldGroup>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={cancel}>
          取消
        </Button>
        <Button type="submit">确定</Button>
      </div>
    </form>
  )
}
