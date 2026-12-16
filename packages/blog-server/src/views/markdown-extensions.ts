import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type CompletionContext,
} from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { sql } from '@codemirror/lang-sql'
import { yaml } from '@codemirror/lang-yaml'
import {
  HighlightStyle,
  LanguageDescription,
  LanguageSupport,
  StreamLanguage,
  syntaxHighlighting,
  syntaxTree,
  bracketMatching,
} from '@codemirror/language'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { searchKeymap } from '@codemirror/search'
import { EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, keymap, lineNumbers, placeholder, type ViewUpdate } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import {
  insertEmptyMarkdownTable,
  markdownTableAutocompleter,
  markdownTables,
  TableStyle,
  TableTheme,
} from 'codemirror-markdown-tables'

const codeLanguages = [
  LanguageDescription.of({ name: 'JavaScript', alias: ['js', 'mjs', 'cjs'], support: javascript() }),
  LanguageDescription.of({ name: 'JSX', support: javascript({ jsx: true }) }),
  LanguageDescription.of({ name: 'TypeScript', alias: ['ts'], support: javascript({ typescript: true }) }),
  LanguageDescription.of({ name: 'TSX', support: javascript({ typescript: true, jsx: true }) }),
  LanguageDescription.of({ name: 'JSON', alias: ['json5'], support: json() }),
  LanguageDescription.of({ name: 'CSS', support: css() }),
  LanguageDescription.of({ name: 'HTML', alias: ['htm', 'xml', 'svg'], support: html() }),
  LanguageDescription.of({ name: 'Python', alias: ['py'], support: python() }),
  LanguageDescription.of({ name: 'SQL', support: sql() }),
  LanguageDescription.of({ name: 'YAML', alias: ['yml'], support: yaml() }),
  LanguageDescription.of({
    name: 'Shell',
    alias: ['sh', 'zsh', 'bash'],
    support: new LanguageSupport(StreamLanguage.define(shell)),
  }),
]
const highlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.strong, fontWeight: 'bold' },
    { tag: tags.emphasis, fontStyle: 'italic' },
    { tag: tags.strikethrough, textDecoration: 'line-through' },
    { tag: tags.link, textDecoration: 'underline', textUnderlineOffset: '0.2em' },
    { tag: tags.processingInstruction, color: 'var(--muted-foreground)' },
    { tag: [tags.keyword, tags.operator, tags.tagName], color: 'var(--destructive)' },
    { tag: [tags.string, tags.number, tags.bool], color: 'light-dark(#087657,#88deb1)' },
    { tag: [tags.variableName, tags.propertyName, tags.typeName], color: 'light-dark(#05669f,#98dcff)' },
    { tag: tags.comment, color: 'var(--muted-foreground)', fontStyle: 'italic' },
  ]),
)

// CodeMirror owns the editable DOM, including virtual lines, gutters and floating panels.
const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--foreground)', fontSize: 'var(--editor-size)' },
  '&.cm-focused': { outline: 'none' },
  '& > .cm-scroller': { fontFamily: 'var(--editor-font)', lineHeight: 'var(--editor-leading)', overflow: 'auto' },
  '& > .cm-scroller > .cm-content': { paddingBlock: 'var(--editor-pad, 4px)', caretColor: 'var(--foreground)' },
  '.cm-line': { padding: '0 6px' },
  '.cm-content > .tbl-table-widget': {
    boxSizing: 'border-box',
    width: '100% !important',
    padding: '12px 16px 12px 6px !important',
  },
  '.tbl-table-widget :is(.tbl-table-wrapper,.tbl-table)': { width: '100% !important', maxWidth: '100%' },
  '.cm-line:has(+ .tbl-table-widget)': { height: 0, lineHeight: 0, overflow: 'hidden' },
  '.cm-gutters': {
    color: 'var(--muted-foreground)',
    background: 'transparent',
    border: 'none',
    fontFamily: 'var(--font-mono)',
    fontSize: '.75em',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 0' },
  '.cm-md-heading': { fontWeight: 'bold', lineHeight: 1.6 },
  '.cm-md-h1': { fontSize: '1.4em' },
  '.cm-md-h2': { fontSize: '1.2em' },
  '.cm-md-h3': { fontSize: '1.15em' },
  '.cm-md-quote': { color: 'var(--muted-foreground)', boxShadow: 'inset 2px 0 var(--border)', paddingLeft: '.75em' },
  '.cm-md-inline-code': {
    fontFamily: 'var(--font-mono)',
    fontSize: '.88em',
    borderRadius: 'calc(var(--radius) - 4px)',
    background: 'var(--muted)',
    padding: '0.1em 0.25em',
  },
  '.cm-md-code': {
    fontFamily: 'var(--font-mono)',
    fontSize: '.8125em',
    lineHeight: '1.6',
    background: 'var(--muted)',
    paddingInline: '1em',
  },
  '.cm-md-open': { borderRadius: 'var(--radius) var(--radius) 0 0' },
  '.cm-md-close': { borderRadius: '0 0 var(--radius) var(--radius)' },
  '.cm-md-open[data-code]::after': {
    content: 'attr(data-code)',
    float: 'right',
    fontSize: '.85em',
    textTransform: 'uppercase',
    color: 'var(--muted-foreground)',
  },
  '.cm-tooltip': {
    zIndex: 30,
    color: 'var(--popover-foreground)',
    background: 'var(--popover)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    boxShadow: 'var(--shadow-md)',
    fontSize: '14px',
    overflow: 'hidden',
  },
  '.cm-tooltip-autocomplete > ul': { minWidth: '12rem', padding: '4px', fontFamily: 'var(--font-sans)' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '6px 10px', borderRadius: 'calc(var(--radius) - 4px)' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { color: 'var(--foreground)', background: 'var(--accent)' },
  '.cm-completionDetail': { float: 'right', fontStyle: 'normal', color: 'var(--muted-foreground)' },
  '.cm-panels': { background: 'var(--background)', color: 'var(--foreground)' },
  '.cm-panel.cm-search': {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '4px',
    padding: '8px 24px 8px 6px',
    fontSize: '13px',
  },
  '.cm-panel.cm-search :is(.cm-textfield,.cm-button)': {
    color: 'inherit',
    font: 'inherit',
    background: 'var(--background)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    padding: '4px 8px',
    maxWidth: '100%',
  },
  '.cm-panel.cm-search label': { display: 'inline-flex', alignItems: 'center' },
})

function decorate(view: EditorView) {
  const { state } = view
  const { doc, selection } = state
  const tree = syntaxTree(state)
  const ranges: Range<Decoration>[] = []
  function hide(from: number, to: number) {
    if (from < to && doc.lineAt(from).to >= to) ranges.push(Decoration.replace({}).range(from, to))
  }
  const touches = (from: number, to: number) => selection.ranges.some(r => r.from <= to && r.to >= from)
  const start = doc.lineAt(view.viewport.from)
  const end = doc.lineAt(view.viewport.to)
  tree.iterate({
    from: start.from,
    to: end.to,
    enter(node) {
      const { from, to, name } = node
      if (name === 'Table' || name === 'Image' || name === 'CodeBlock') return false
      if (name === 'FencedCode') {
        const first = doc.lineAt(from).number
        const last = doc.lineAt(to).number
        const lang = node.node.getChild('CodeInfo')
        const info = lang ? state.sliceDoc(lang.from, lang.to) : ''
        for (let n = Math.max(first, start.number); n <= Math.min(last, end.number); n++) {
          const line = doc.line(n)
          const open = n === first
          const close = n === last && !open && /^\s*(?:`{3,}|~{3,})\s*$/.test(line.text)
          const folded = !touches(line.from, line.to)
          const cls = open ? ' cm-md-open' : close ? ' cm-md-close' : ''
          ranges.push(
            Decoration.line({
              class: `cm-md-code${cls}`,
              attributes: open && folded ? { 'data-code': info } : undefined,
            }).range(line.from),
          )
          if (folded && (open || close)) hide(line.from, line.to)
        }
        return false
      }
      if (name.startsWith('ATXHeading')) {
        const line = doc.lineAt(from)
        ranges.push(Decoration.line({ class: `cm-md-heading cm-md-h${name.at(-1)}` }).range(line.from))
        if (!touches(line.from, line.to))
          for (const mark of node.node.getChildren('HeaderMark')) hide(mark.from, Math.min(mark.to + 1, line.to))
      } else if (name === 'QuoteMark') {
        const line = doc.lineAt(from)
        ranges.push(Decoration.line({ class: 'cm-md-quote' }).range(line.from))
        if (!touches(line.from, line.to)) hide(from, to + (state.sliceDoc(to, to + 1) === ' ' ? 1 : 0))
      } else if (name === 'InlineCode') {
        ranges.push(Decoration.mark({ class: 'cm-md-inline-code' }).range(from, to))
        if (!touches(from, to)) for (const mark of node.node.getChildren('CodeMark')) hide(mark.from, mark.to)
      } else if (name === 'EmphasisMark' || name === 'StrikethroughMark') {
        const parent = node.node.parent
        if (parent && !touches(parent.from, parent.to)) hide(from, to)
      } else if (name === 'Link' && !touches(from, to)) {
        const marks = node.node.getChildren('LinkMark')
        if (marks.length >= 2) {
          hide(from, marks[0].to)
          hide(marks[1].from, to)
        }
      }
    },
  })
  return Decoration.set(ranges, true)
}
const liveMarkdown = ViewPlugin.fromClass(
  class {
    decorations: ReturnType<typeof decorate>
    constructor(view: EditorView) {
      this.decorations = decorate(view)
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.selectionSet ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
        this.decorations = decorate(update.view)
    }
  },
  { decorations: plugin => plugin.decorations },
)

const tableText = '|   |   |\n| --- | --- |\n|   |   |'
const blocks = [
  ['标题 1', '#'],
  ['标题 2', '##'],
  ['标题 3', '###'],
  ['符号列表', '-'],
  ['有序列表', '1.'],
  ['引用', '>'],
  ['分隔线', '---'],
  ['代码', '```'],
  ['表格', '|'],
].map(([label, detail]) => ({
  label,
  detail,
  apply: detail === '|' ? tableText : detail === '---' || detail === '```' ? detail : `${detail} `,
}))
function slash(context: CompletionContext) {
  const line = context.state.doc.lineAt(context.pos)
  const prefix = context.state.sliceDoc(line.from, context.pos)
  const match = /^\s*\/(\S*)$/.exec(prefix)
  if (!match) return null
  for (let node = syntaxTree(context.state).resolve(context.pos, -1); node.parent; node = node.parent) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') return null
  }
  return {
    from: line.from + prefix.indexOf('/'),
    filter: false as const,
    options: blocks.filter(item => item.label.includes(match[1]) || item.detail.startsWith(match[1])),
  }
}

export type Format = '## ' | '**' | '*' | 'link' | '> ' | '- ' | '`' | 'table'
export function formatMarkdown(view: EditorView, format: Format) {
  const { state } = view
  const { from, to } = state.selection.main
  const line = state.doc.lineAt(from)
  view.focus()
  if (format === 'table') {
    if (line.length) view.dispatch({ changes: { from: line.to, insert: '\n\n' }, selection: { anchor: line.to + 2 } })
    return insertEmptyMarkdownTable()(view)
  }
  if (format.endsWith(' ')) {
    const remove = line.text.startsWith(format)
    const offset = remove ? -format.length : format.length
    const move = (pos: number) => Math.max(line.from, pos + offset)
    view.dispatch({
      changes: { from: line.from, to: line.from + (remove ? format.length : 0), insert: remove ? '' : format },
      selection: { anchor: move(from), head: move(to) },
      scrollIntoView: true,
      userEvent: 'input',
    })
  } else {
    const left = format === 'link' ? '[' : format
    const right = format === 'link' ? '](https://)' : format
    const remove =
      format !== 'link' &&
      from >= left.length &&
      state.sliceDoc(from - left.length, from) === left &&
      state.sliceDoc(to, to + right.length) === right
    const offset = remove ? -left.length : left.length
    const changes = remove
      ? [
          { from: from - left.length, to: from },
          { from: to, to: to + right.length },
        ]
      : [
          { from, insert: left },
          { from: to, insert: right },
        ]
    view.dispatch({
      changes,
      selection: { anchor: from + offset, head: to + offset },
      userEvent: 'input',
      scrollIntoView: true,
    })
  }
  return true
}

function completeFence(view: EditorView) {
  const { state } = view
  const pos = state.selection.main.head
  const line = state.doc.lineAt(pos)
  if (pos !== line.to || !state.selection.main.empty || !/^```[\w+-]*$/.test(line.text)) return false
  const node = syntaxTree(state).resolve(pos, -1)
  if (
    node.parent?.name !== 'FencedCode' ||
    node.parent.from !== line.from ||
    node.parent.getChildren('CodeMark').length > 1
  )
    return false
  view.dispatch({ changes: { from: pos, insert: '\n\n```' }, selection: { anchor: pos + 1 }, userEvent: 'input' })
  return true
}

export function markdownExtensions(host: HTMLElement) {
  const language = markdown({ base: markdownLanguage, codeLanguages })
  // The table extension installs its theme on :root. Resolve the scoped control tokens here.
  const styles = getComputedStyle(host)
  const token = (name: string) => styles.getPropertyValue(`--${name}`).trim()
  return [
    EditorView.contentAttributes.of({
      'aria-label': '正文',
      'aria-multiline': 'true',
      spellcheck: 'false',
      autocorrect: 'off',
      autocapitalize: 'off',
    }),
    EditorView.lineWrapping,
    history(),
    lineNumbers(),
    closeBrackets(),
    bracketMatching(),
    theme,
    highlight,
    liveMarkdown,
    placeholder('按 / 选择格式'),
    language,
    language.language.data.of({ autocomplete: slash }),
    language.language.data.of({ autocomplete: markdownTableAutocompleter() }),
    autocompletion({ icons: false, interactionDelay: 0, defaultKeymap: false }),
    keymap.of([
      ...completionKeymap,
      { key: 'Mod-b', run: view => formatMarkdown(view, '**'), stopPropagation: true },
      { key: 'Mod-i', run: view => formatMarkdown(view, '*'), stopPropagation: true },
      { key: 'Alt-Mod-t', run: insertEmptyMarkdownTable() },
      { key: 'Enter', run: completeFence },
      ...closeBracketsKeymap,
      ...historyKeymap,
      ...searchKeymap,
      ...defaultKeymap,
      indentWithTab,
    ]),
    EditorState.phrases.of({
      Find: '查找',
      Replace: '替换',
      next: '下一个',
      previous: '上一个',
      all: '全部',
      replace: '替换',
      'replace all': '全部替换',
      'match case': '区分大小写',
      regexp: '正则',
      'by word': '全词匹配',
      close: '关闭',
      'Go to line': '跳转到行',
      go: '跳转',
    }),
    markdownTables({
      handlePosition: 'inside',
      globalKeyBindings: [...historyKeymap, ...searchKeymap],
      extensions: [markdown({ base: markdownLanguage }), highlight, keymap.of(defaultKeymap)],
      theme: TableTheme.light.with({
        '--tbl-theme-row-background': token('card'),
        '--tbl-theme-even-row-background': `color-mix(in srgb, ${token('foreground')} 4%, ${token('card')})`,
        '--tbl-theme-header-row-background': `color-mix(in srgb, ${token('foreground')} 9%, ${token('card')})`,
        '--tbl-theme-text-color': token('foreground'),
        '--tbl-theme-border-color': `color-mix(in srgb, ${token('foreground')} 16%, transparent)`,
        '--tbl-theme-border-active-color': token('primary'),
        '--tbl-theme-outline-color': token('primary'),
        '--tbl-theme-border-hover-color': token('ring'),
        '--tbl-theme-menu-background': token('popover'),
        '--tbl-theme-menu-text-color': token('foreground'),
        '--tbl-theme-menu-hover-background': token('accent'),
      }),
      style: TableStyle.default.with({
        '--tbl-style-font-family': 'var(--editor-font, var(--font-sans))',
        '--tbl-style-menu-font-family': 'var(--font-sans)',
      }),
    }),
  ]
}
