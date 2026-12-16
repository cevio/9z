import { linesPage, type LinesRequest, listPageNumber } from '../http/lines.js'
import { blogHome } from '../protocol/routes.js'

async function home({ read, call, data }: LinesRequest) {
  const page = listPageNumber(data.rawQuery.page) || 1
  const limit = 10
  const input = read.listPosts.inputSchema.parse({ page, limit })
  const [articles, categories, tags, archive] = await Promise.all([
    read.listPosts(input, call),
    read.listCategories({}, call),
    read.listTags({}, call),
    read.archive({ limit: 0, monthLimit: 6 }, call),
  ])
  return {
    kind: 'list',
    title: '博客',
    section: blogHome,
    term: null,
    limit,
    page,
    categories,
    tags: tags.slice(0, 12),
    months: archive.months,
    ...articles,
  } as const
}

export default linesPage(blogHome, home)
