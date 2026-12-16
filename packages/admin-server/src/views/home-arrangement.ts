import type { HomeBlock, HomeContent, HomeLayout } from '@9z/home-shared/home-layout'

type Service = Extract<HomeBlock, { kind: 'rsc' }>
export type Leaf = HomeContent & { key: string }
export type Column = { key: string; items: Leaf[] }
export type Group = { kind: 'columns'; key: string; cols: Column[]; sizes: number[] }
export type Row = Leaf | (Service & { key: string }) | Group
export type Draft = { title: string; footer: string; blocks: Row[] }
export type Drop = { id: string; edge: 'left' | 'right' | 'before' | 'after' | 'append' }
export type Spot =
  | { row: Row; col?: undefined; list: Row[]; block: Row }
  | { row: Group; col: Column; list: Leaf[]; block?: Leaf }

export function isContent(block: Row): block is Leaf {
  return block.kind !== 'rsc' && block.kind !== 'columns'
}

// The initial tree must have identical keys during server rendering and hydration.
export function readDraft({ title, footer, blocks }: HomeLayout): Draft {
  let id = 0
  const key = () => String(++id)
  return {
    title,
    footer,
    blocks: blocks.map(block => {
      if (block.kind !== 'columns') return { ...block, key: key() }
      return {
        kind: 'columns',
        key: key(),
        sizes: block.columns.map(col => col.width),
        cols: block.columns.map(col => ({ key: key(), items: col.blocks.map(b => ({ ...b, key: key() })) })),
      }
    }),
  }
}

export function writeDraft({ title, footer, blocks }: Draft, revision: number): HomeLayout {
  return {
    title,
    footer,
    revision,
    blocks: blocks.map(({ key, ...block }) => {
      if (block.kind !== 'columns') return block
      return {
        kind: 'columns',
        columns: block.cols.map((col, i) => ({
          width: block.sizes[i],
          blocks: col.items.map(({ key, ...content }) => content),
        })),
      }
    }),
  }
}

const column = (items: Leaf[] = []): Column => ({ key: crypto.randomUUID(), items })
export const equal = (count: number): number[] => Array(count).fill(100 / count)
export function group(sizes: number[], items: Leaf[][] = []): Group {
  return { kind: 'columns', key: crypto.randomUUID(), cols: sizes.map((_, i) => column(items[i])), sizes }
}

export function flatten(row: Group) {
  return row.cols.flatMap(col => col.items)
}

export function resizeGroup(row: Group, sizes: number[]): Group {
  const cols = sizes.map((_, i) => row.cols[i] ?? column())
  if (row.cols.length > cols.length) {
    const last = cols[cols.length - 1]
    cols[cols.length - 1] = { ...last, items: [...last.items, ...row.cols.slice(cols.length).flatMap(c => c.items)] }
  }
  return { ...row, cols, sizes }
}

export function locate(rows: Row[], key: string): Spot | undefined {
  for (const row of rows) {
    if (row.key === key) return { block: row, row, list: rows }
    if (row.kind !== 'columns') continue
    for (const col of row.cols) {
      if (col.key === key) return { row, col, list: col.items }
      const block = col.items.find(b => b.key === key)
      if (block) return { row, col, block, list: col.items }
    }
  }
}

export function replace(rows: Row[], key: string, items: Row[]): Row[] {
  const spot = locate(rows, key)
  if (!spot?.block) return rows
  if (!spot.col) return rows.flatMap(row => (row === spot.row ? items : row))
  if (!items.every(isContent)) return rows
  return changeColumn(
    rows,
    spot.row,
    spot.col,
    spot.list.flatMap(b => (b.key === key ? items : b)),
  )
}

function changeColumn(rows: Row[], row: Group, col: Column, items: Leaf[]) {
  return rows.map(b => (b === row ? { ...row, cols: row.cols.map(c => (c === col ? { ...c, items } : c)) } : b))
}

export function addInside(rows: Row[], id: string, block: Leaf) {
  const spot = locate(rows, id)
  return spot?.col ? changeColumn(rows, spot.row, spot.col, [...spot.list, block]) : rows
}

// Clean up only the vacated column, after its content has been inserted at the destination.
function cleanup(rows: Row[], oldCol?: Column) {
  if (!oldCol) return rows
  const spot = locate(rows, oldCol.key)
  if (!spot?.col || spot.list.length) return rows
  const { row, col } = spot
  const cols = row.cols.filter(c => c !== col)
  if (cols.length === 1) return replace(rows, row.key, cols[0].items)
  const widths = row.sizes.filter((_, i) => row.cols[i] !== col)
  const sum = widths.reduce((a, b) => a + b, 0)
  return replace(rows, row.key, [{ ...row, cols, sizes: widths.map(n => (n * 100) / sum) }])
}

export function erase(rows: Row[], key: string) {
  return cleanup(replace(rows, key, []), locate(rows, key)?.col)
}

export function move(rows: Row[], key: string, { id, edge }: Drop) {
  const src = locate(rows, key)
  const target = locate(rows, id)
  if (!src?.block || !target || key === id || target.row === src.block) return rows
  const { block } = src
  if (target.col && !isContent(block)) return rows
  const rest = replace(rows, key, [])
  const to = locate(rest, id)
  if (!to) return rows
  let placed: Row[] | undefined
  if (edge === 'append' && to.col && isContent(block)) {
    placed = addInside(rest, id, block)
  } else if ((edge === 'before' || edge === 'after') && to.block) {
    placed = replace(rest, id, edge === 'before' ? [block, to.block] : [to.block, block])
  } else if ((edge === 'left' || edge === 'right') && isContent(block)) {
    if (to.col) {
      if (to.row.cols.length >= 4 || (src.col === target.col && src.col?.items.length === 1)) return rows
      const cols = [...to.row.cols]
      cols.splice(cols.indexOf(to.col) + Number(edge === 'right'), 0, column([block]))
      placed = replace(rest, to.row.key, [{ ...to.row, cols, sizes: equal(cols.length) }])
    } else if (isContent(to.block)) {
      const pair = edge === 'left' ? [[block], [to.block]] : [[to.block], [block]]
      placed = replace(rest, id, [group(equal(2), pair)])
    }
  }
  return placed ? cleanup(placed, src.col) : rows
}
