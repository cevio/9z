import { linesPage, type LinesRequest, listPageNumber } from '../http/lines.js'
import { BlogError } from '../models/operations.js'
import { archiveFilter, archiveMonthLimit } from '../protocol/inputs.js'

async function archives({ read, call, data }: LinesRequest) {
  const page = listPageNumber(data.rawQuery.page)
  if (!page) throw new BlogError('missing')
  const fields: Record<string, number> = {}
  for (const key of archiveFilter.keyof().options) {
    const values = data.rawQuery[key]
    if (values?.length === 1 && /^\d+$/u.test(values[0])) fields[key] = Number(values[0])
  }
  const filter = archiveFilter.safeParse(fields)
  const selection = filter.success ? filter.data : {}
  const limit = 10
  const input = read.archive.inputSchema.parse({ ...selection, page, limit, monthLimit: archiveMonthLimit })
  const result = await read.archive(input, call)
  if (page > 1 && !result.items.length) throw new BlogError('missing')
  return { kind: 'archives', title: '归档', selection, page, limit, ...result } as const
}

export default linesPage('archives', archives)
