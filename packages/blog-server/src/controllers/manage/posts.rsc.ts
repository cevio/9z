import { queryValues } from '../../http/query.js'
import { managementPage, type ManagementRequest } from '../../http/management.js'
import { BlogError } from '../../models/operations.js'

async function results({ models: { blogPosts }, call }: ManagementRequest, filters: Record<string, string | number>) {
  const { mode, ...values } = filters
  const { listPage, search, archiveList } = blogPosts
  switch (mode) {
    case 'search': {
      const { q, ...fields } = values
      const input = search.inputSchema.parse({ ...fields, query: q })
      return { ...(await search(input, call)), months: [] }
    }
    case 'archive':
      return archiveList(archiveList.inputSchema.parse(values), call)
    case undefined:
      return { ...(await listPage(listPage.inputSchema.parse(values), call)), months: [] }
    default:
      throw new BlogError('invalid')
  }
}

async function load(request: ManagementRequest) {
  const { models, data, call } = request
  const { id, ...filters } = queryValues(data.rawQuery, [
    'year',
    'month',
    'startYear',
    'startMonth',
    'endYear',
    'endMonth',
    'page',
    'limit',
    'monthLimit',
  ])
  const { read } = models.blogPosts
  const key = id === undefined ? null : read.inputSchema.parse({ id })
  const [page, item, categories, tags] = await Promise.all([
    results(request, filters),
    key ? read(key, call) : null,
    models.blogPublic.listCategories({}, call),
    models.blogPublic.listTags({}, call),
  ])
  // An existing assignment may be outside the bounded public directories.
  const choices = categories.map(({ id, name }) => ({ id, name }))
  const labels = tags.map(({ id, name }) => ({ id, name }))
  if (item) {
    if (!choices.some(choice => choice.id === item.categoryId))
      choices.push(await models.blogCategories.read({ id: item.categoryId }, call))
    const available = new Set(labels.map(label => label.id))
    labels.push(...item.tags.filter(tag => !available.has(tag.id)))
  }
  return { resource: 'posts', ...page, item, choices, labels } as const
}

export default managementPage('posts', load)
