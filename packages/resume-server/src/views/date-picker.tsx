'use client'

import { useState } from 'react'
import CalendarDays from 'lucide-react/icons/calendar-days'
import ChevronLeft from 'lucide-react/icons/chevron-left'
import ChevronRight from 'lucide-react/icons/chevron-right'
import { Button } from '@9z/ui-shared/button'
import { Calendar, zhCN } from '@9z/ui-shared/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@9z/ui-shared/popover'
import { Separator } from '@9z/ui-shared/separator'
import { Choice } from './controls.js'
import { padded } from './presentation.js'

const months = Array.from({ length: 12 }, (_, i) => [String(i + 1), `${i + 1} 月`])
const monthValue = (year: number, month: number) => `${String(year).padStart(4, '0')}-${padded(month)}`
const asDate = (value: string) => new Date(`${value.length === 7 ? `${value}-01` : value}T12:00:00`)

type Props = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  day: boolean
  disabled?: boolean
  invalid: boolean
}

export function DatePicker({ id, label, value, onChange, day, disabled, invalid }: Props) {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState(() => new Date())
  const year = view.getFullYear()
  const month = view.getMonth() + 1
  const move = (offset: number) => {
    const next = new Date(view)
    next.setMonth(month - 1 + offset, 1)
    setView(next)
  }
  const choose = (next: string) => {
    onChange(next)
    setOpen(false)
  }
  function selectDate(date: Date) {
    const next = monthValue(date.getFullYear(), date.getMonth() + 1)
    choose(day ? `${next}-${padded(date.getDate())}` : next)
  }
  return (
    <Popover
      open={open}
      onOpenChange={next => {
        if (next) setView(value ? asDate(value) : new Date())
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          variant="outline"
          className="w-full min-w-0 justify-between font-normal tabular-nums data-[empty=true]:text-muted-foreground"
          data-empty={!value}
          aria-label={label}
          aria-description={value || '未填写'}
          aria-invalid={invalid}
          disabled={disabled}
        >
          {value || (day ? '选择日期' : '选择月份')}
          <CalendarDays className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        data-ui-theme="site"
        aria-label={label}
        collisionPadding={8}
        className="flex max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-1rem)] flex-col gap-3 overflow-y-auto p-3"
      >
        <div className="flex items-center justify-between gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={day ? '上个月' : '上一年'}
            disabled={year === 0 && (!day || month === 1)}
            onClick={() => move(day ? -1 : -12)}
          >
            <ChevronLeft />
          </Button>
          <Choice
            label="年份"
            className="h-8 gap-1 px-2"
            value={String(year)}
            items={Array.from({ length: 121 }, (_, i) => year + 10 - i)
              .filter(y => y >= 0 && y <= 9999)
              .map(y => [String(y), `${y} 年`])}
            onChange={v => setView(asDate(monthValue(Number(v), month)))}
          />
          {day && (
            <Choice
              label="月份"
              className="h-8 gap-1 px-2"
              value={String(month)}
              items={months}
              onChange={v => setView(asDate(monthValue(year, Number(v))))}
            />
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={day ? '下个月' : '下一年'}
            disabled={year === 9999 && (!day || month === 12)}
            onClick={() => move(day ? 1 : 12)}
          >
            <ChevronRight />
          </Button>
        </div>
        {day ? (
          <Calendar
            mode="single"
            required
            locale={zhCN}
            hideNavigation
            classNames={{ month_caption: 'sr-only' }}
            className="w-full p-0 [--cell-size:2.25rem]"
            month={view}
            onMonthChange={setView}
            selected={value ? asDate(value) : undefined}
            onSelect={selectDate}
          />
        ) : (
          <div className="grid grid-cols-3 gap-1">
            {months.map(([number, text]) => {
              const next = monthValue(year, Number(number))
              return (
                <Button
                  key={number}
                  variant={next === value ? 'default' : 'ghost'}
                  aria-pressed={next === value}
                  onClick={() => choose(next)}
                >
                  {text}
                </Button>
              )
            })}
          </div>
        )}
        <Separator />
        <div className="flex items-center justify-between">
          <Button size="sm" variant="ghost" disabled={!value} onClick={() => choose('')}>
            清空
          </Button>
          <Button size="sm" variant="secondary" onClick={() => selectDate(new Date())}>
            {day ? '今天' : '本月'}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
