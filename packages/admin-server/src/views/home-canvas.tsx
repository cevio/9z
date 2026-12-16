import { contributionKey, homeSections, type HomeContent } from '@9z/home-shared/home-layout'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Button } from '@9z/ui-shared/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuGroup,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@9z/ui-shared/dropdown-menu'
import { Item, ItemActions, ItemContent } from '@9z/ui-shared/item'
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
  type Layout,
  type GroupImperativeHandle,
} from '@9z/ui-shared/resizable'
import { columnsFit } from '@9z/ui-shared/responsive-columns'
import { Separator } from '@9z/ui-shared/separator'
import { useDraggable } from '@dnd-kit/react'
import { cn } from 'cn'
import AlignLeft from 'lucide-react/icons/align-left'
import ArrowDown from 'lucide-react/icons/arrow-down'
import ArrowLeft from 'lucide-react/icons/arrow-left'
import ArrowRight from 'lucide-react/icons/arrow-right'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import Settings2 from 'lucide-react/icons/settings-2'
import ArrowUp from 'lucide-react/icons/arrow-up'
import Check from 'lucide-react/icons/check'
import ChevronDown from 'lucide-react/icons/chevron-down'
import Columns2 from 'lucide-react/icons/columns-2'
import Columns3 from 'lucide-react/icons/columns-3'
import Columns4 from 'lucide-react/icons/columns-4'
import Ellipsis from 'lucide-react/icons/ellipsis'
import GripVertical from 'lucide-react/icons/grip-vertical'
import Heading2 from 'lucide-react/icons/heading-2'
import ImageIcon from 'lucide-react/icons/image'
import Link2 from 'lucide-react/icons/link-2'
import PanelLeft from 'lucide-react/icons/panel-left'
import PanelRight from 'lucide-react/icons/panel-right'
import Pencil from 'lucide-react/icons/pencil'
import Plus from 'lucide-react/icons/plus'
import Rows2 from 'lucide-react/icons/rows-2'
import Trash2 from 'lucide-react/icons/trash-2'

import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  isContent,
  group,
  resizeGroup,
  move,
  erase,
  replace,
  flatten,
  equal,
  type Group,
  type Row,
  type Column,
  type Drop,
  type Spot,
} from './home-arrangement.js'
import { InlineFields, TextEdit } from './home-block-form.js'
import { BlockRead, lastLink } from './home-content.js'
import { DragCanvas, Marker } from './home-drag.js'
import { tools, useEditor } from './home-editor-state.js'

export const icons: Record<HomeContent['kind'], typeof Heading2> = {
  heading: Heading2,
  paragraph: AlignLeft,
  link: Link2,
  image: ImageIcon,
}
const hit = 'max-sm:size-11'
const actionButton = 'max-sm:min-h-11'
const presets = [
  { label: '两栏等宽', sizes: [50, 50], icon: Columns2 },
  { label: '左宽右窄', sizes: [60, 40], icon: PanelLeft },
  { label: '左窄右宽', sizes: [40, 60], icon: PanelRight },
  { label: '三栏等宽', sizes: equal(3), icon: Columns3 },
  { label: '四栏等宽', sizes: equal(4), icon: Columns4 },
]
const colName = (n: number) => ['', '', '两栏', '三栏', '四栏'][n]
const colIcon = (n: number) => [Columns2, Columns3, Columns4][n - 2]
const pct = (sizes: number[]) => {
  if (sizes.length === 3 && sizes.every(n => Math.abs(n - 100 / 3) < 0.05)) return sizes.map(() => '33.3%')
  const total = sizes.reduce((a, b) => a + b, 0)
  let last = 0,
    run = 0
  return sizes.map(v => {
    run += v
    const at = Math.round((run / total) * 100)
    const part = at - last
    last = at
    return `${part}%`
  })
}
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, set] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    set(el.clientWidth)
    const ro = new ResizeObserver(() => set(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}
function LayoutOptions({ onSelect, active }: { onSelect: (sizes: number[]) => void; active?: number[] }) {
  return (
    <DropdownMenuGroup>
      {presets.map(({ label, sizes, icon: Icon }) => (
        <DropdownMenuItem
          key={label}
          aria-label={label}
          className={cn(actionButton, 'gap-2.5')}
          onSelect={() => onSelect(sizes)}
        >
          <Icon />
          {label}
          <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            {sizes.length === 2 && (sizes[0] === 50 ? '1 : 1' : sizes[0] === 60 ? '3 : 2' : '2 : 3')}
            {active && <Check className={cn('size-3.5', pct(sizes).join() !== pct(active).join() && 'invisible')} />}
          </span>
        </DropdownMenuItem>
      ))}
    </DropdownMenuGroup>
  )
}
export function AddGroupChoices() {
  const ctx = useEditor()
  return (
    <div className="col-span-full grid grid-cols-2 gap-2 @min-[35rem]/page:grid-cols-3">
      {[2, 3, 4].map(n => {
        const Icon = colIcon(n)
        return (
          <Button
            key={n}
            variant="outline"
            className={cn('h-10', n === 4 && '@max-[35rem]/page:col-span-full')}
            onClick={() => ctx.newGroup(equal(n))}
          >
            <Icon />
            {colName(n)}布局
          </Button>
        )
      })}
    </div>
  )
}
function CellAdd({ col, index }: { col: Column; index: number }) {
  const ctx = useEditor()
  const toAdd = useRef<HomeContent | null>(null)
  const label = `在第${index + 1}栏添加内容`
  const empty = !col.items.length
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={empty ? 'outline' : 'ghost'}
          size="sm"
          disabled={!!ctx.invalid}
          aria-label={label}
          className={cn(
            'w-full text-muted-foreground hover:text-foreground max-sm:h-11',
            empty
              ? 'h-16 border-dashed'
              : 'h-7 gap-1 text-xs [@media(hover:hover)]:opacity-0 group-hover/column:opacity-100 group-focus-within/column:opacity-100 data-[state=open]:opacity-100',
          )}
        >
          <Plus className="size-3.5" />
          {empty ? '添加内容' : '添加'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="center"
        sideOffset={5}
        data-ui-theme="control"
        className="w-36"
        onCloseAutoFocus={e => {
          if (toAdd.current) {
            e.preventDefault()
            ctx.add(toAdd.current, col.key)
            toAdd.current = null
          }
        }}
      >
        <DropdownMenuLabel>第 {index + 1} 栏</DropdownMenuLabel>
        <DropdownMenuGroup>
          {tools.map(tool => {
            const Icon = icons[tool.kind]
            return (
              <DropdownMenuItem
                className={actionButton}
                key={tool.kind}
                onSelect={() => {
                  toAdd.current = tool
                }}
              >
                <Icon />
                {ctx.nameOf(tool)}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
function LayoutPicker({ row, ratios, stack }: { row: Group; ratios: number[]; stack: boolean }) {
  const ctx = useEditor()
  const n = row.cols.length
  const Icon = colIcon(n)
  const set = (sizes: number[]) => ctx.change(replace(ctx.rows, row.key, [resizeGroup(row, sizes)]))
  const split = () => ctx.change(replace(ctx.rows, row.key, flatten(row)))
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            disabled={!!ctx.invalid}
            aria-label="调整分栏布局"
            className="h-8 gap-1.5 px-0 text-sm text-muted-foreground hover:text-foreground max-sm:h-11 has-[>svg]:px-0"
          >
            <Icon />
            {colName(n)}
            <ChevronDown className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" data-ui-theme="control" className="w-48">
          <DropdownMenuLabel>分栏布局</DropdownMenuLabel>
          <LayoutOptions onSelect={set} active={ratios} />
          <DropdownMenuSeparator />
          <DropdownMenuItem className={actionButton} onSelect={split}>
            <Rows2 />
            拆为单行
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {!stack && (
        <span className="text-xs font-normal whitespace-nowrap text-muted-foreground tabular-nums">
          {pct(ratios).join(' / ')}
        </span>
      )}
      {stack && (
        <span className="text-xs text-muted-foreground" aria-description={pct(ratios).join(' / ')}>
          窄屏纵排
        </span>
      )}
    </div>
  )
}

function CanvasActions({
  block,
  spot,
  open,
  setOpen,
}: {
  block: Row
  spot: Spot
  open: boolean
  setOpen: (open: boolean) => void
}) {
  const ctx = useEditor()
  const edit = useRef(false)
  const { list, col, row } = spot
  const index = list.findIndex(b => b.key === block.key)
  const title = ctx.nameOf(block)
  const moveTo = (id: string, edge: Drop['edge']) => ctx.change(move(ctx.rows, block.key, { id, edge }))
  const set = (sizes: number[]) =>
    isContent(block) && ctx.change(replace(ctx.rows, block.key, [group(sizes, [[block]])]))
  const remove = () => ctx.change(erase(ctx.rows, block.key))
  const other = col ? row.cols.indexOf(col) : -1
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size={col ? 'icon-xs' : 'icon-sm'}
          disabled={!!ctx.invalid}
          aria-label={`${title}操作`}
          title={`${title}操作`}
          className={hit}
        >
          <Ellipsis className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        data-ui-theme="control"
        align="end"
        className="w-40"
        onCloseAutoFocus={e => {
          if (edit.current) {
            e.preventDefault()
            edit.current = false
            if (isContent(block)) ctx.begin(block)
          }
        }}
      >
        <DropdownMenuGroup>
          {block.kind === 'site-intro' && (
            <>
              <DropdownMenuItem asChild>
                <ButtonLink
                  variant="ghost"
                  size="sm"
                  {...ctx.settingsLink}
                  className="h-auto w-full justify-start px-2 has-[>svg]:px-2"
                >
                  <Settings2 />
                  前往站点设置
                  <ArrowUpRight aria-hidden className="ml-auto size-3.5" />
                </ButtonLink>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          {isContent(block) && (
            <DropdownMenuItem
              className={actionButton}
              onSelect={() => {
                edit.current = true
              }}
            >
              <Pencil />
              编辑
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className={actionButton}
            disabled={!index}
            onSelect={() => moveTo(list[index - 1].key, 'before')}
          >
            <ArrowUp />
            上移
          </DropdownMenuItem>
          <DropdownMenuItem
            className={actionButton}
            disabled={index === list.length - 1}
            onSelect={() => moveTo(list[index + 1].key, 'after')}
          >
            <ArrowDown />
            下移
          </DropdownMenuItem>
          {col && (
            <>
              {other > 0 && (
                <DropdownMenuItem className={actionButton} onSelect={() => moveTo(row.cols[other - 1].key, 'append')}>
                  <ArrowLeft />
                  移到左栏
                </DropdownMenuItem>
              )}
              {other < row.cols.length - 1 && (
                <DropdownMenuItem className={actionButton} onSelect={() => moveTo(row.cols[other + 1].key, 'append')}>
                  <ArrowRight />
                  移到右栏
                </DropdownMenuItem>
              )}
              <DropdownMenuItem className={actionButton} onSelect={() => moveTo(row.key, 'after')}>
                <Rows2 />
                移出分栏
              </DropdownMenuItem>
            </>
          )}
          {!col && isContent(block) && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className={actionButton}>
                <Columns2 />
                转为分栏
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent data-ui-theme="control" className="w-44">
                <LayoutOptions onSelect={set} />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {block.kind === 'columns' && (
            <DropdownMenuItem
              className={actionButton}
              onSelect={() => ctx.change(replace(ctx.rows, block.key, flatten(block)))}
            >
              <Rows2 />
              拆为单行
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem className={actionButton} variant="destructive" onSelect={remove}>
          <Trash2 />
          {block.kind === 'columns' ? '移除整行' : '移除'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
function CanvasLine({
  block,
  children,
  stack = false,
  parent,
}: {
  block: Row
  children?: ReactNode
  stack?: boolean
  parent?: { row: Group; col: Column }
}) {
  const ctx = useEditor()
  const spot: Spot = parent ? { ...parent, list: parent.col.items } : { row: block, block, list: ctx.rows }
  const sub = !!spot.col
  const narrow = sub && !stack
  const first = !spot.col || stack || spot.row.cols[0] === spot.col
  const last = !spot.col || stack || spot.row.cols.at(-1) === spot.col
  const [open, setOpen] = useState(false)
  const title = ctx.nameOf(block)
  const { ref, handleRef, isDragSource } = useDraggable({
    id: block.key,
    type: isContent(block) ? 'content' : 'row',
    disabled: !!ctx.session,
  })
  if (isContent(block) && ctx.session?.block.key === block.key)
    return (
      <div
        data-cell={block.key}
        data-kind={block.kind}
        data-nested={sub || undefined}
        className={cn('flex min-w-0', sub ? 'py-1' : 'py-2')}
      >
        <InlineFields block={block} compact={narrow} />
      </div>
    )
  const actions = cn(
    'absolute z-10 -translate-y-1/2 text-muted-foreground',
    block.kind === 'site-intro'
      ? 'top-6'
      : block.kind === 'rsc' && ctx.catalog.get(contributionKey(block))?.preview
        ? 'top-[30px]'
        : 'top-1/2',
    !open &&
      !isDragSource &&
      '[@media(hover:hover)]:opacity-0 group-hover/line:opacity-100 group-focus-within/line:opacity-100',
  )
  const grip = (
    <Button
      ref={handleRef}
      variant="ghost"
      size={narrow ? 'icon-xs' : 'icon-sm'}
      aria-label={`拖动${title}`}
      title="拖动排序，或按空格和方向键移动"
      className={cn('touch-none cursor-grab active:cursor-grabbing', !narrow && hit)}
    >
      <GripVertical className="size-4" />
    </Button>
  )
  return (
    <Item
      asChild
      size="sm"
      className={cn(
        'group/line relative min-w-0 flex-nowrap gap-0 border-0 px-0',
        sub ? 'py-1' : block.kind === 'site-intro' || block.kind === 'rsc' ? 'py-2' : 'py-0',
        sub && lastLink(spot.list, block) && 'mt-auto',
        isDragSource && 'opacity-40',
      )}
    >
      <div ref={ref} data-cell={block.key} data-kind={block.kind} data-nested={sub || undefined}>
        <ItemActions className={cn(actions, '-translate-x-1/2', first ? '-left-5' : '-left-4')}>{grip}</ItemActions>
        <ItemContent className="min-w-0 gap-0">
          {children ||
            (isContent(block) ? (
              <TextEdit
                block={block}
                className={cn(
                  'max-w-full',
                  sub && 'py-1',
                  block.kind === 'heading' && ctx.lead.has(block) && '@container/intro w-full',
                )}
              >
                <BlockRead block={block} nested={sub} />
              </TextEdit>
            ) : (
              <BlockRead block={block} />
            ))}
        </ItemContent>
        <ItemActions className={cn(actions, 'translate-x-1/2', last ? '-right-5' : '-right-4')}>
          <CanvasActions spot={spot} block={block} open={open} setOpen={setOpen} />
        </ItemActions>
        {sub && <Marker id={block.key} />}
      </div>
    </Item>
  )
}
function ColumnContent({
  row,
  col,
  index,
  stack = false,
}: {
  row: Group
  col: Column
  index: number
  stack?: boolean
}) {
  return (
    <section
      className="group/column relative flex h-full min-w-0 flex-col gap-1.5"
      data-col={col.key}
      aria-label={`第${index + 1}栏`}
    >
      {col.items.map(b => (
        <CanvasLine key={b.key} block={b} parent={{ row, col }} stack={stack} />
      ))}
      <CellAdd col={col} index={index} />
      <Marker id={col.key} />
    </section>
  )
}
const panelID = (c: Column) => `panel-${c.key}`
function ColumnRow({ row }: { row: Group }) {
  const ctx = useEditor()
  const [frame, width] = useWidth()
  const [live, setLive] = useState<number[]>()
  const groupRef = useRef<GroupImperativeHandle>(null)
  const count = row.cols.length
  const stacked = !columnsFit(width, count)

  const layout = useMemo(
    () => Object.fromEntries(row.cols.map((c, i) => [panelID(c), row.sizes[i]])),
    [row.cols, row.sizes],
  )
  const asSizes = (values: Layout) => row.cols.map(c => values[panelID(c)])
  const signature = row.cols.map(c => c.key).join('-')

  useLayoutEffect(() => {
    if (stacked) {
      setLive(undefined)
      return
    }
    groupRef.current?.setLayout(layout)
  }, [layout, stacked])
  return (
    <div ref={frame} className="flex min-w-0 flex-col gap-3 pt-1">
      <CanvasLine block={row}>
        <LayoutPicker row={row} ratios={live?.length === count ? live : row.sizes} stack={stacked} />
      </CanvasLine>
      {stacked ? (
        <div className="flex min-w-0 flex-col gap-3">
          {row.cols.map((c, i) => (
            <Fragment key={c.key}>
              {!!i && <Separator />}
              <ColumnContent row={row} col={c} index={i} stack />
            </Fragment>
          ))}
        </div>
      ) : (
        <ResizablePanelGroup
          key={signature}
          groupRef={groupRef}
          orientation="horizontal"
          disabled={!!ctx.invalid}
          className="h-auto min-w-0 items-stretch"
          style={{ overflow: 'visible' }}
          defaultLayout={layout}
          onLayoutChange={values => {
            const s = asSizes(values)
            if (s.every(Number.isFinite)) setLive(s)
          }}
          onLayoutChanged={(values, meta) => {
            if (!meta.isUserInteraction) return
            const sizes = asSizes(values)
            if (sizes.some((v, i) => Math.abs(v - row.sizes[i]) > 0.01))
              ctx.change(replace(ctx.rows, row.key, [{ ...row, sizes }]))
          }}
        >
          {row.cols.map((c, i) => (
            <Fragment key={c.key}>
              {!!i && (
                <ResizableHandle
                  aria-label={`调整第${i}栏宽度`}
                  withHandle
                  className="mx-8 shrink-0 [&>div]:border-border [&>div]:text-muted-foreground [&>div]:bg-background"
                />
              )}
              <ResizablePanel id={panelID(c)} minSize="132px" style={{ overflow: 'visible' }}>
                <ColumnContent row={row} col={c} index={i} />
              </ResizablePanel>
            </Fragment>
          ))}
        </ResizablePanelGroup>
      )}
    </div>
  )
}

export function EditableCanvas() {
  const { rows } = useEditor()
  const starts = new Set(
    homeSections(rows)
      .slice(1)
      .map(([head]) => head.key),
  )
  return (
    <DragCanvas>
      {rows.map(b => (
        <li key={b.key} data-row={b.key} className="relative min-w-0">
          {starts.has(b.key) && <Separator className="mt-3 mb-6" />}
          {b.kind === 'columns' ? <ColumnRow row={b} /> : <CanvasLine block={b} />}
          <Marker id={b.key} />
        </li>
      ))}
    </DragCanvas>
  )
}
