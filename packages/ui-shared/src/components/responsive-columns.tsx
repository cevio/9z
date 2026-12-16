import { Children, type CSSProperties, type ReactNode } from 'react'
import { Separator } from './separator.js'

// Leave room for the resize handles and the controls on either side of each column.
const layouts: Record<number, { minimum: number; grid: string; rule: string }> = {
  2: { minimum: 480, grid: '@min-[480px]/columns:grid-cols-(--tracks)', rule: '@min-[480px]/columns:block' },
  3: { minimum: 544, grid: '@min-[544px]/columns:grid-cols-(--tracks)', rule: '@min-[544px]/columns:block' },
  4: { minimum: 747, grid: '@min-[747px]/columns:grid-cols-(--tracks)', rule: '@min-[747px]/columns:block' },
}

export function columnsFit(width: number, count: number) {
  return width >= layouts[count].minimum
}

export function ResponsiveColumns({
  widths,
  children,
  divided,
}: {
  widths: number[]
  children?: ReactNode
  divided?: boolean
}) {
  const layout = layouts[widths.length]
  const tracks = widths.map(width => `minmax(0, ${width}fr)`).join(' ')
  return (
    <div data-slot="responsive-columns" className="@container/columns w-full min-w-0">
      <div
        className={`grid min-w-0 grid-cols-1 gap-x-[65px] gap-y-6 ${layout.grid}`}
        style={{ '--tracks': tracks } as CSSProperties}
      >
        {divided
          ? Children.map(children, (child, index) => (
              <div className="relative flex min-w-0">
                {index > 0 && (
                  <Separator orientation="vertical" className={`absolute -left-[33px] hidden ${layout.rule}`} />
                )}
                {child}
              </div>
            ))
          : children}
      </div>
    </div>
  )
}
