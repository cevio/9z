import { Badge } from '@9z/ui-shared/badge'
import { ItemGroup } from '@9z/ui-shared/item'
import { Separator } from '@9z/ui-shared/separator'
import { DragDropProvider, DragOverlay } from '@dnd-kit/react'
import { cn } from 'cn'
import GripVertical from 'lucide-react/icons/grip-vertical'
import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { locate, isContent, move, type Drop, type Row } from './home-arrangement.js'
import { useEditor } from './home-editor-state.js'

const DropContext = createContext<Drop | undefined>(undefined)
export function Marker({ id }: { id: string }) {
  const dest = useContext(DropContext)
  if (!dest || dest.id !== id) return null
  const side = dest.edge
  const vertical = side === 'left' || side === 'right'
  return (
    <Separator
      orientation={vertical ? 'vertical' : 'horizontal'}
      aria-hidden="true"
      data-insertion={side}
      className={cn(
        'pointer-events-none absolute z-20 rounded-full bg-site-current',
        vertical ? 'inset-y-0 data-[orientation=vertical]:w-0.5' : 'inset-x-0 data-[orientation=horizontal]:h-0.5',
        side === 'left' ? '-left-2' : side === 'right' ? '-right-2' : side === 'before' ? '-top-0.5' : '-bottom-0.5',
      )}
    />
  )
}

function aim(
  container: HTMLElement,
  rows: Row[],
  source: string,
  { x, y }: { x: number; y: number },
): Drop | undefined {
  const host = container.getBoundingClientRect()
  if (x < host.left - 48 || x > host.right + 48 || y < host.top - 34 || y > host.bottom + 40) return
  const src = locate(rows, source)
  if (!src?.block) return
  function closest(root: HTMLElement, selector: string) {
    let best: HTMLElement | undefined
    let distance = Infinity
    for (const node of Array.from(root.querySelectorAll<HTMLElement>(selector))) {
      const r = node.getBoundingClientRect()
      const gap = Math.max(0, r.left - x, x - r.right, r.top - y, y - r.bottom)
      if (gap < distance) {
        best = node
        distance = gap
      }
    }
    return best
  }
  const parent = closest(container, '[data-row]')
  const row = rows.find(r => r.key === parent?.dataset.row)
  if (!parent || !row || row.key === source) return
  const id = row.key
  const rect = parent.getBoundingClientRect()
  const vertical = (id: string, r: DOMRect): Drop => ({ id, edge: y < r.y + r.height / 2 ? 'before' : 'after' })
  if (row.kind !== 'columns') {
    if (isContent(src.block) && isContent(row) && x >= rect.x && x <= rect.right && y >= rect.top && y <= rect.bottom) {
      const side = Math.min(65, rect.width * 0.16)
      if (x < rect.left + side) return { id, edge: 'left' }
      if (x > rect.right - side) return { id, edge: 'right' }
    }
    return vertical(id, rect)
  }
  const node = closest(parent, '[data-col]')
  const col = row.cols.find(c => c.key === node?.dataset.col)
  if (!node || !col) return
  const c = node.getBoundingClientRect()
  if (!isContent(src.block) || y < c.top - 5 || y > rect.bottom - 2 || x < rect.left - 6 || x > rect.right + 6)
    return vertical(id, rect)
  const gutter = Math.min(c.width * 0.14, 36)
  if (
    row.cols.length < 4 &&
    !(src.col === col && col.items.length === 1) &&
    parent.querySelector('[data-slot=resizable-panel-group]')
  ) {
    if (x < c.left + gutter) return { id: col.key, edge: 'left' }
    if (x > c.right - gutter) return { id: col.key, edge: 'right' }
  }
  const target = closest(node, '[data-cell]')
  if (!target || y > target.getBoundingClientRect().bottom + 6) return { id: col.key, edge: 'append' }
  const tid = target.dataset.cell
  if (tid && tid !== source) return vertical(tid, target.getBoundingClientRect())
}

function nextKeyDrop(rows: Row[], source: string, selection: Drop | undefined, key: string): Drop | undefined {
  const loc = locate(rows, source)
  if (!loc?.block) return
  const { list, block, col, row } = loc
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    if (!col) return
    const target = row.cols[row.cols.indexOf(col) + (key === 'ArrowLeft' ? -1 : 1)]
    if (target) return { id: target.key, edge: 'append' }
    return { id: row.key, edge: key === 'ArrowLeft' ? 'before' : 'after' }
  }
  const direction = key === 'ArrowDown' ? 1 : -1
  const origin = (list as Row[]).indexOf(block)
  const cursor = selection ? list.findIndex(b => b.key === selection.id) : -1
  const next = Math.min(list.length - 1, Math.max(0, (cursor < 0 ? origin : cursor) + direction))
  if (next !== origin) return { id: list[next].key, edge: next < origin ? 'before' : 'after' }
}

export function DragCanvas({ children }: { children: ReactNode }) {
  const { rows, change, nameOf } = useEditor()
  const [drag, setDrag] = useState<string>()
  const [hint, setHint] = useState<Drop>()
  const target = useRef<Drop | undefined>(undefined)
  const frame = useRef<HTMLOListElement>(null)
  function indicate(d?: Drop) {
    if (target.current?.id === d?.id && target.current?.edge === d?.edge) return
    target.current = d
    setHint(d)
  }
  const dragged = drag && locate(rows, drag)?.block
  return (
    <DragDropProvider
      onDragStart={e => {
        setDrag(String(e.operation.source?.id))
        indicate()
      }}
      onDragMove={e => {
        const id = String(e.operation.source?.id)
        if (e.nativeEvent instanceof KeyboardEvent) indicate(nextKeyDrop(rows, id, target.current, e.nativeEvent.key))
        else if (frame.current) indicate(aim(frame.current, rows, id, e.to ?? e.operation.position.current))
      }}
      onDragEnd={e => {
        if (!e.canceled && target.current) change(move(rows, String(e.operation.source?.id), target.current))
        indicate()
        setDrag(undefined)
      }}
    >
      <DropContext.Provider value={hint}>
        <ItemGroup
          ref={frame}
          aria-label="正文区块"
          className="col-start-2 m-0 min-w-0 list-none gap-y-1 p-0 sm:gap-y-3"
        >
          {children}
        </ItemGroup>
      </DropContext.Provider>
      <DragOverlay dropAnimation={null}>
        {dragged && (
          <Badge data-ui-theme="control" className="pointer-events-none gap-1 px-2 py-1 text-xs shadow-sm">
            <GripVertical />
            {dragged.kind === 'columns'
              ? '整行分栏'
              : dragged.kind === 'rsc'
                ? `${nameOf(dragged)} · 整行`
                : hint?.edge === 'left'
                  ? '向左分栏'
                  : hint?.edge === 'right'
                    ? '向右分栏'
                    : nameOf(dragged)}
          </Badge>
        )}
      </DragOverlay>
    </DragDropProvider>
  )
}
