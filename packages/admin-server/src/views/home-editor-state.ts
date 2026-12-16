import {
  contributionKey,
  homeContentSchema,
  homeLayoutSchema,
  savedHomeSchema,
  type HomeBlock,
  type HomeContent,
  type HomeContribution,
  type HomeLayout,
} from '@9z/home-shared/home-layout'
import { createContext, useContext, useEffect, useRef, useState, useMemo } from 'react'
import {
  addInside,
  group,
  isContent,
  readDraft,
  replace,
  writeDraft,
  type Draft,
  type Leaf,
  type Row,
} from './home-arrangement.js'

export type Editable =
  | Leaf
  | { kind: 'title'; text: string; key: 'title' }
  | { kind: 'footer'; text: string; key: 'footer' }
type Session = { block: Editable; before: Draft; adding?: boolean }
type NewBlock = Exclude<HomeBlock, { kind: 'columns' }>

export const contentNames = {
  heading: '标题',
  paragraph: '段落',
  image: '图片',
  link: '链接',
  title: '站点名称',
  footer: '页脚',
  columns: '分栏',
}

export const tools: HomeContent[] = [
  { kind: 'heading', text: '' },
  { kind: 'paragraph', text: '' },
  { kind: 'image', alt: '', src: '' },
  { kind: 'link', text: '', href: '' },
]

function check({ key, ...data }: Editable) {
  const parsed =
    data.kind === 'title' || data.kind === 'footer'
      ? homeLayoutSchema.shape[data.kind].safeParse(data.text)
      : homeContentSchema.safeParse(data)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return { field: issue.path[0] ?? 'text', message: issue.message }
  }
}

export function useHomeEditor(layout: HomeLayout, contributions: HomeContribution[], savePath: string) {
  const [draft, setDraft] = useState(() => readDraft(layout))
  const [saved, setSaved] = useState(() => writeDraft(draft, layout.revision))
  const [session, setSession] = useState<Session>()
  const [picker, setPicker] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])

  const rows = draft.blocks
  const catalog = useMemo(() => new Map(contributions.map(entry => [contributionKey(entry), entry])), [contributions])
  const nameOf = (block: Row | HomeContent) =>
    block.kind === 'rsc' ? (catalog.get(contributionKey(block))?.title ?? block.id) : contentNames[block.kind]
  const invalid = session && check(session.block)
  const payload = useMemo(() => writeDraft(draft, saved.revision), [draft, saved.revision])
  const dirty = useMemo(() => JSON.stringify(payload) !== JSON.stringify(saved), [payload, saved])
  const close = () => setSession(undefined)
  function cancel() {
    if (session) setDraft(session.before)
    close()
  }
  function begin(block: Editable) {
    if (invalid) return
    setError('')
    setPicker(false)
    setSession({ block, before: draft })
  }
  function change(blocks: Row[]) {
    setError('')
    setDraft({ ...draft, blocks })
  }
  function add(tool: NewBlock, colID?: string) {
    const block = { ...tool, key: crypto.randomUUID() }
    setPicker(false)
    if (isContent(block)) setSession({ block, before: draft, adding: true })
    change(colID && isContent(block) ? addInside(rows, colID, block) : [...rows, block])
  }
  function newGroup(sizes: number[]) {
    const row = group(sizes)
    setPicker(false)
    change([...rows, row])
    requestAnimationFrame(() => document.querySelector(`[data-row="${row.key}"]`)?.scrollIntoView({ block: 'nearest' }))
  }
  function updateBlock(block: Editable) {
    if (!session) return
    setSession({ ...session, block })
    if (block.kind === 'title' || block.kind === 'footer') setDraft({ ...draft, [block.kind]: block.text })
    else change(replace(rows, block.key, [block]))
  }
  async function save() {
    const request = new AbortController()
    pending.current = request
    setSaving(true)
    setError('')
    try {
      const response = await fetch(savePath, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: request.signal,
      })
      if (!response.ok) {
        if (response.status === 413) setError('内容过长，请精简后再保存。')
        else if ([400, 401, 403, 409].includes(response.status)) setError((await response.json()).error)
        else setError('保存失败，请稍后重试。')
        return
      }
      const { revision } = savedHomeSchema.parse(await response.json())
      setSaved({ ...payload, revision })
    } catch {
      if (!request.signal.aborted) setError('未能确认保存结果，请检查网络后刷新页面。')
    } finally {
      pending.current = null
      setSaving(false)
    }
  }
  return {
    draft,
    rows,
    catalog,
    nameOf,
    begin,
    session,
    close,
    cancel,
    updateBlock,
    picker,
    setPicker,
    add,
    invalid,
    newGroup,
    change,
    dirty,
    saving,
    error,
    save,
  }
}

export const EditContext = createContext<ReturnType<typeof useHomeEditor> | null>(null)
export function useEditor() {
  const state = useContext(EditContext)
  if (!state) throw new Error('Missing home editor')
  return state
}
