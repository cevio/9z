'use client'

import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { FieldError } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { useState, type FormEvent } from 'react'
import type { Archives } from '../protocol/views.js'
import { archiveFilter } from '../protocol/inputs.js'
import { BlogSelect } from './blog-select.js'

type Selection = Archives['selection']
const months = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, `${i + 1} 月`]))

function period(year?: number, month?: number) {
  return year && month ? `${year}-${String(month).padStart(2, '0')}` : ''
}

export function ArchiveFilter({
  path,
  selection = {},
  admin = false,
}: {
  path: string
  selection?: Selection
  admin?: boolean
}) {
  const [range, setRange] = useState(!!selection.startYear)
  const [invalid, setInvalid] = useState(false)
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
    const query = new URLSearchParams()
    if (admin) query.set('mode', 'archive')
    for (const [key, value] of Object.entries(filter.data)) query.set(key, String(value))
    window.location.assign(query.size ? `${path}?${query}` : path)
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
      <ButtonLink variant="ghost" href={admin ? `${path}?mode=archive` : path}>
        重置
      </ButtonLink>
      {invalid && <FieldError>{range ? '结束月份不能早于开始月份。' : '选择月份时请同时填写年份。'}</FieldError>}
    </form>
  )
}
