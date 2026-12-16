'use client'

import { Button } from '@9z/ui-shared/button'
import { FieldSet } from '@9z/ui-shared/field'
import { Card, CardFooter } from '@9z/ui-shared/card'
import {
  DropdownMenu,
  DropdownMenuGroup,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@9z/ui-shared/dropdown-menu'
import { Separator } from '@9z/ui-shared/separator'
import { openSearchPanel } from '@codemirror/search'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { cn } from 'cn'
import Bold from 'lucide-react/icons/bold'
import ChevronDown from 'lucide-react/icons/chevron-down'
import Code2 from 'lucide-react/icons/code-2'
import Columns2 from 'lucide-react/icons/columns-2'
import Ellipsis from 'lucide-react/icons/ellipsis'
import Eye from 'lucide-react/icons/eye'
import EyeOff from 'lucide-react/icons/eye-off'
import Focus from 'lucide-react/icons/focus'
import Heading2 from 'lucide-react/icons/heading-2'
import Italic from 'lucide-react/icons/italic'
import Link2 from 'lucide-react/icons/link-2'
import List from 'lucide-react/icons/list'
import Quote from 'lucide-react/icons/quote'
import Search from 'lucide-react/icons/search'
import Table2 from 'lucide-react/icons/table-2'
import Type from 'lucide-react/icons/type'
import type { LucideIcon } from 'lucide-react/types'
import {
  useDeferredValue,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react'
import { z } from 'zod'
import { postInput } from '../protocol/inputs.js'
import { IconButton } from './management-actions.js'
import { formatMarkdown, markdownExtensions, type Format } from './markdown-extensions.js'
import { MarkdownContent } from './markdown.js'
import { readingInfo } from './reading.js'

const formats: [string, LucideIcon, Format][] = [
  ['二级标题', Heading2, '## '],
  ['加粗', Bold, '**'],
  ['斜体', Italic, '*'],
  ['插入链接', Link2, 'link'],
  ['引用', Quote, '> '],
  ['无序列表', List, '- '],
  ['行内代码', Code2, '`'],
  ['表格', Table2, 'table'],
]
const pressed = 'aria-pressed:bg-accent aria-pressed:text-foreground'

export type EditorHandle = { preview: () => void; locate: (line: number, column: number) => void }
type Props = {
  text: string
  onChange: (value: string) => void
  busy: boolean
  children: ReactNode
  ref: Ref<EditorHandle>
}
function Preview({ text, split, numbers }: { text: string; split: boolean; numbers: boolean }) {
  const current = useDeferredValue(text)
  const markdown = useMemo(
    () => <MarkdownContent headings={readingInfo(current).headings}>{current}</MarkdownContent>,
    [current],
  )
  return (
    <div
      id="preview"
      className={cn(
        'lines-markdown min-w-0 overflow-y-auto px-3 py-5 text-[15px] text-foreground/90 sm:px-6! [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:text-base [&_p]:my-3 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
        split ? 'border-l border-solid border-border' : numbers ? 'pl-[42px] sm:pl-[42px]!' : 'sm:pl-[22px]!',
      )}
    >
      {markdown}
    </div>
  )
}

export default function MarkdownEditor({ text, onChange, busy, children, ref }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const [width, setWidth] = useState(0)
  const [reading, preview] = useState(false)
  const [split, setSplit] = useState(false)
  const [numbers, setNumbers] = useState(true)
  const [focus, setFocus] = useState(false)
  const [font, setFont] = useState('16')
  const [mono, setMono] = useState(false)
  const [comfortable, setComfort] = useState(false)
  const [position, move] = useState({ line: 1, column: 1 })
  const length = useMemo(() => z.util.codePointLength(text), [text])
  const limit = postInput.shape.content.maxLength
  const showNumbers = numbers && width >= 540
  const both = split && !reading && width >= 840
  const savedScroll = useRef(0)
  const first = useRef(text)
  const update = useEffectEvent(onChange)
  const center = useEffectEvent((editor: EditorView) => {
    if (!focus || reading) return
    editor.requestMeasure({
      key: editor,
      read: v =>
        v.lineBlockAt(v.state.selection.main.head).top -
        v.scrollDOM.clientHeight / 2 +
        v.defaultLineHeight / 2 +
        v.documentPadding.top,
      write: (top, v) => {
        v.scrollDOM.scrollTop = top
      },
    })
  })
  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    const parent = element.closest('section')
    if (!parent) return
    const observe = new ResizeObserver(() => setWidth(parent.clientWidth))
    observe.observe(parent)
    setWidth(parent.clientWidth)
    // The table plugin aligns cell padding on mount. Keep those edits out of both the draft and undo history.
    let interactive = false
    const begin = () => {
      interactive = true
    }
    element.addEventListener('focusin', begin, { once: true })
    element.addEventListener('pointerdown', begin, { once: true })
    element.addEventListener('drop', begin, { once: true })
    const editor = new EditorView({
      parent: element,
      doc: first.current,
      extensions: [
        markdownExtensions(element),
        EditorState.transactionExtender.of(tr =>
          tr.docChanged && !interactive ? { annotations: Transaction.addToHistory.of(false) } : null,
        ),
        EditorView.updateListener.of(event => {
          if (event.docChanged && interactive) update(event.state.doc.toString())
          if (event.selectionSet || event.docChanged) {
            const head = event.state.selection.main.head
            const line = event.state.doc.lineAt(head)
            move({ line: line.number, column: head - line.from + 1 })
            if (!event.transactions.some(t => t.isUserEvent('select.pointer'))) center(event.view)
          }
        }),
      ],
    })
    view.current = editor
    if (location.hash === '#preview') {
      preview(true)
      history.replaceState(history.state, '', location.pathname + location.search)
    }
    return () => {
      element.removeEventListener('focusin', begin)
      element.removeEventListener('pointerdown', begin)
      element.removeEventListener('drop', begin)
      observe.disconnect()
      editor.destroy()
      view.current = null
    }
  }, [])
  useLayoutEffect(() => {
    if (width < 840) setSplit(false)
  }, [width])
  useLayoutEffect(() => {
    const editor = view.current
    if (!editor) return
    if (focus && !reading) {
      const pad = () =>
        editor.dom.style.setProperty(
          '--editor-pad',
          `${Math.max(0, (editor.scrollDOM.clientHeight - Number(font) * (comfortable ? 2 : 1.7)) / 2)}px`,
        )
      const observer = new ResizeObserver(() => {
        pad()
        center(editor)
      })
      observer.observe(editor.scrollDOM)
      pad()
      center(editor)
      return () => {
        observer.disconnect()
        editor.dom.style.removeProperty('--editor-pad')
      }
    }
  }, [focus, reading, font, comfortable])
  useLayoutEffect(() => {
    if (reading || !view.current) return
    view.current.requestMeasure()
    view.current.scrollDOM.scrollTop = savedScroll.current
  }, [reading])
  function togglePreview() {
    if (view.current && !reading) savedScroll.current = view.current.scrollDOM.scrollTop
    preview(!reading)
  }
  useImperativeHandle(ref, () => ({
    preview() {
      if (!reading) togglePreview()
    },
    locate(line, column) {
      preview(false)
      requestAnimationFrame(() => {
        const current = view.current
        if (!current) return
        const target = current.state.doc.line(Math.min(line, current.state.doc.lines))
        const anchor = Math.min(target.to, target.from + column - 1)
        current.focus()
        current.dispatch({
          selection: { anchor, head: target.to },
          effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
        })
      })
    },
  }))
  const count = width >= 492 ? 8 : width >= 448 ? 6 : width >= 406 ? 5 : width >= 364 ? 4 : width >= 322 ? 3 : 2
  function format(value: Format) {
    if (view.current) formatMarkdown(view.current, value)
  }
  return (
    <Card
      inert={busy}
      className={cn(
        'mx-auto w-full min-w-0 flex-1 gap-0 overflow-hidden border-0 py-0 shadow-none',
        both ? 'max-w-[112rem]' : 'max-w-4xl',
      )}
    >
      <div
        className={cn(
          'flex flex-col gap-2 pr-2 pt-1 pb-4 sm:pr-5! sm:pt-3!',
          showNumbers ? 'pl-[42px]!' : 'pl-3! sm:pl-[22px]!',
        )}
      >
        {children}
      </div>
      <Separator />
      <FieldSet aria-label="正文工具栏" className="flex-row min-w-0 items-center justify-center gap-0.5 py-2">
        <IconButton
          label={reading ? '退出预览' : '预览'}
          icon={reading ? EyeOff : Eye}
          onClick={togglePreview}
          className={reading ? 'bg-accent text-foreground' : ''}
        />
        {width >= 840 && (
          <IconButton
            label="分屏"
            icon={Columns2}
            aria-pressed={both}
            className={pressed}
            onClick={() => {
              if (!reading && view.current) savedScroll.current = view.current.scrollDOM.scrollTop
              preview(false)
              setSplit(!both)
            }}
          />
        )}
        <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />
        {formats.slice(0, count).map(([label, icon, value]) => (
          <IconButton key={value} label={label} disabled={reading} icon={icon} onClick={() => format(value)} />
        ))}
        {count < formats.length && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground max-sm:size-10"
                disabled={reading}
                aria-label="更多格式"
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent data-ui-theme="control" align="end" onCloseAutoFocus={event => event.preventDefault()}>
              <DropdownMenuGroup>
                {formats.slice(count).map(([label, Icon, value]) => (
                  <DropdownMenuItem key={value} className="max-sm:min-h-10" onSelect={() => format(value)}>
                    <Icon />
                    {label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />
        <IconButton
          label="正文查找"
          disabled={reading}
          icon={Search}
          onClick={() => {
            if (view.current) openSearchPanel(view.current)
          }}
        />
        <IconButton
          label="专注模式"
          disabled={reading}
          icon={Focus}
          aria-pressed={focus && !reading}
          className={pressed}
          onClick={() => {
            setFocus(!focus)
            view.current?.focus()
          }}
        />
      </FieldSet>
      <Separator />
      <div className="relative min-h-72 flex-1">
        <div className={cn('absolute inset-0 grid min-w-0 grid-cols-1 grid-rows-1', both && 'grid-cols-2!')}>
          <div
            ref={host}
            className={cn(
              'min-w-0 py-4 pr-2 sm:pr-5! [&_.cm-lineNumbers]:w-9!',
              reading && 'hidden',
              !showNumbers && 'pl-1.5 sm:pl-4 [&_.cm-gutters]:hidden!',
            )}
            style={
              {
                '--editor-size': `${font}px`,
                '--editor-leading': comfortable ? 2 : 1.7,
                '--editor-font': mono ? 'var(--font-mono)' : 'var(--font-sans)',
              } as CSSProperties
            }
          />
          {(both || reading) && <Preview text={text} split={both} numbers={showNumbers} />}
        </div>
      </div>
      <Separator />
      <CardFooter
        className={cn(
          'min-h-11 flex-wrap justify-between gap-1 px-0 pr-1! py-1.5 sm:pr-4!',
          showNumbers ? 'pl-[42px]!' : 'pl-3! sm:pl-[22px]!',
        )}
      >
        <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
          <span>
            {length.toLocaleString('zh-CN')}
            {limit && length >= limit ? ` / ${limit.toLocaleString('zh-CN')}` : ' 字符'}
          </span>
          {!reading && (
            <>
              <Separator orientation="vertical" className="data-[orientation=vertical]:h-3" />
              <span>
                行 {position.line}，列 {position.column}
              </span>
            </>
          )}
        </div>
        {reading ? (
          <span className="text-xs text-muted-foreground">预览</span>
        ) : (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {focus && width >= 590 && <span>专注模式</span>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="px-2 text-xs font-normal text-muted-foreground max-sm:min-h-10"
                  aria-label="排版设置"
                >
                  <Type className="size-3.5" />
                  {font} px
                  <ChevronDown className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent data-ui-theme="control" align="end" className="w-44" side="top">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>正文字号</DropdownMenuLabel>
                </DropdownMenuGroup>
                <DropdownMenuRadioGroup value={font} onValueChange={setFont}>
                  {['14', '16', '18'].map(value => (
                    <DropdownMenuRadioItem key={value} value={value}>
                      {value} px
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuCheckboxItem checked={comfortable} onCheckedChange={setComfort}>
                    宽松行距
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuCheckboxItem checked={mono} onCheckedChange={setMono}>
                    等宽字体
                  </DropdownMenuCheckboxItem>
                  {width >= 540 && (
                    <DropdownMenuCheckboxItem checked={numbers} onCheckedChange={setNumbers}>
                      行号
                    </DropdownMenuCheckboxItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </CardFooter>
    </Card>
  )
}
