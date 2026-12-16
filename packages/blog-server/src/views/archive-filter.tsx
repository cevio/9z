'use client'

import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { FieldError } from '@9z/ui-shared/field'
import { Tabs, TabsList, TabsTrigger } from '@9z/ui-shared/tabs'
import Funnel from 'lucide-react/icons/funnel'
import RotateCcw from 'lucide-react/icons/rotate-ccw'
import { Input } from '@9z/ui-shared/input'
import { useState, type FormEvent } from 'react'
import type { Archives } from '../protocol/views.js'
import { archiveFilter } from '../protocol/inputs.js'
import { destination } from '../protocol/routes.js'
import { BlogSelect } from './blog-select.js'

type Selection = Archives['selection']
const months = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, `${i + 1} 月`]))

function period(year?: number, month?: number) {
  return year && month ? `${year}-${String(month).padStart(2, '0')}` : ''
}

export function ArchiveFilter({
  path,
  selection = {},
  years: published,
}: {
  path: string
  selection?: Selection
  years?: Archives['years']
}) {
  const [range, setRange] = useState(!!selection.startYear)
  const [invalid, setInvalid] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const [startYear, startMonth] = String(fields.get('start')).split('-').map(Number)
    const [endYear, endMonth] = String(fields.get('end')).split('-').map(Number)
    const single: Selection = {}
    if (fields.get('year')) single.year = Number(fields.get('year'))
    if (fields.get('month')) single.month = Number(fields.get('month'))
    const filter = archiveFilter.safeParse(range ? { startYear, startMonth, endYear, endMonth } : single)
    if (!filter.success) {
      setInvalid(true)
      return
    }
    const dates = Object.fromEntries(Object.entries(filter.data).map(([key, value]) => [key, String(value)]))
    window.location.assign(destination(path, dates))
  }
  if (published) {
    const years = new Set(published)
    for (const year of [selection.year, selection.startYear, selection.endYear]) if (year) years.add(year)
    if (!years.size) years.add(new Date().getUTCFullYear())
    const ordered = Array.from(years).sort((a, b) => b - a)
    const yearOptions = Object.fromEntries(ordered.map(year => [year, String(year)]))
    const periods = Object.fromEntries(
      ordered.flatMap(year =>
        Object.keys(months).map(month => [period(year, Number(month)), `${year} 年 ${months[month]}`]),
      ),
    )
    const clear = () => setInvalid(false)
    const field =
      'shrink-0 [&>[data-slot=select-value]]:transition-colors @max-[36rem]/archive:px-2 @max-[36rem]/archive:gap-1 @max-[36rem]/archive:text-[13px] @max-[36rem]/archive:[&>svg]:size-3 @max-[21.5rem]/archive:px-1.5 @max-[21.5rem]/archive:text-xs'
    const dateField =
      field +
      ' tabular-nums @max-[21.5rem]/archive:[&>svg]:hidden @max-[26rem]/archive:px-1 @max-[21.5rem]/archive:px-1'
    const dateLabel = (value: string, label: string) => (
      <>
        <span className="hidden @min-[36rem]/archive:inline">{label}</span>
        <span className="@min-[36rem]/archive:hidden">{value.replace('-', '.')}</span>
      </>
    )
    const action = 'transition-colors @max-[30rem]/archive:size-8 @max-[30rem]/archive:px-0!'
    const tab =
      'transition-colors @max-[26rem]/archive:px-1.5 @max-[26rem]/archive:text-[13px] @max-[21.5rem]/archive:text-xs @max-[21.5rem]/archive:px-0.5'
    const choice = (name: string, initial: string) => ({
      name,
      size: 'sm' as const,
      value: draft[name] ?? initial,
      onValueChange(value: string) {
        clear()
        setDraft(current => ({ ...current, [name]: value }))
      },
    })
    const periodProps = { options: periods, className: dateField, display: dateLabel }
    return (
      <form aria-label="归档筛选" onSubmit={submit} className="@container/archive mb-9">
        <div className="flex items-center gap-1 @min-[22rem]/archive:gap-1.5 @min-[30rem]/archive:gap-2">
          <Tabs
            value={range ? 'range' : 'single'}
            onValueChange={value => {
              clear()
              setRange(value === 'range')
            }}
          >
            <TabsList aria-label="时间范围" className="group-data-[orientation=horizontal]/tabs:h-8">
              <TabsTrigger className={tab} value="single" aria-label="按年月">
                <span>
                  <span className="hidden @min-[26rem]/archive:inline">按</span>年月
                </span>
              </TabsTrigger>
              <TabsTrigger className={tab} value="range" aria-label="时间段">
                <span>
                  时<span className="hidden @min-[26rem]/archive:inline">间</span>段
                </span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {range ? (
            <div className="contents" key="range">
              <BlogSelect
                {...periodProps}
                label="起始月份"
                {...choice('start', period(selection.startYear, selection.startMonth) || period(ordered.at(-1), 1))}
              />
              <span className="shrink-0 text-xs text-muted-foreground">至</span>
              <BlogSelect
                {...periodProps}
                label="结束月份"
                {...choice('end', period(selection.endYear, selection.endMonth) || period(ordered[0], 12))}
              />
            </div>
          ) : (
            <div className="contents" key="single">
              <BlogSelect
                className={field}
                label="年份"
                {...choice('year', String(selection.year ?? ''))}
                options={yearOptions}
                emptyLabel="全部年份"
                display={value =>
                  value || (
                    <span>
                      全部<span className="hidden @min-[21.5rem]/archive:inline">年份</span>
                    </span>
                  )
                }
              />
              <BlogSelect
                className={field}
                label="月份"
                {...choice('month', String(selection.month ?? ''))}
                options={months}
                emptyLabel="全年"
              />
            </div>
          )}
          <Button size="sm" className={action} type="submit" aria-label="筛选" title="筛选">
            <Funnel className="@min-[30rem]/archive:hidden" />
            <span className="hidden @min-[30rem]/archive:inline">筛选</span>
          </Button>
          <ButtonLink href={path} size="sm" className={action} variant="ghost" aria-label="重置" title="重置">
            <RotateCcw className="@min-[30rem]/archive:hidden" />
            <span className="hidden @min-[30rem]/archive:inline">重置</span>
          </ButtonLink>
        </div>
        {invalid && (
          <FieldError className="mt-2">
            {range ? '结束月份不能早于开始月份。' : '选择月份时请同时填写年份。'}
          </FieldError>
        )}
      </form>
    )
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2" onChange={() => setInvalid(false)}>
      <BlogSelect
        label="时间范围"
        value={range ? 'range' : 'single'}
        options={{ single: '年份或月份', range: '起止月份' }}
        onValueChange={value => {
          setInvalid(false)
          setRange(value === 'range')
        }}
      />
      {range ? (
        <>
          <Input
            className="w-44"
            name="start"
            aria-label="开始月份"
            type="month"
            min="1970-01"
            max="9999-12"
            defaultValue={period(selection.startYear, selection.startMonth)}
            required
          />
          <Input
            className="w-44"
            name="end"
            aria-label="结束月份"
            type="month"
            min="1970-01"
            max="9999-12"
            defaultValue={period(selection.endYear, selection.endMonth)}
            required
          />
        </>
      ) : (
        <>
          <Input
            className="w-28"
            name="year"
            aria-label="年份"
            type="number"
            min={1970}
            max={9999}
            defaultValue={selection.year}
            placeholder="全部年份"
          />
          <BlogSelect
            name="month"
            label="月份"
            defaultValue={String(selection.month ?? '')}
            options={months}
            emptyLabel="全年"
            onValueChange={() => setInvalid(false)}
          />
        </>
      )}
      <Button type="submit">筛选</Button>
      <ButtonLink variant="ghost" href={path}>
        重置
      </ButtonLink>
      {invalid && <FieldError>{range ? '结束月份不能早于开始月份。' : '选择月份时请同时填写年份。'}</FieldError>}
    </form>
  )
}
