import { articlePageSize } from '../protocol/configs.js'
import { linesPage, type LinesRequest, listPageNumber } from '../http/lines.js'
import { blogHome } from '../protocol/routes.js'

async function home({ read, call, data, reading }: LinesRequest) {
  const page = listPageNumber(data.rawQuery.page) || 1
  const limit = articlePageSize(reading.pageSize, 'home')
  const input = read.listPosts.inputSchema.parse({ page, limit })
  const articles = await read.listPosts(input, call)
  return {
    kind: 'list',
    title: '博客',
    section: blogHome,
    term: null,
    limit,
    page,
    ...articles,
  } as const
}

export default linesPage(blogHome, home)
