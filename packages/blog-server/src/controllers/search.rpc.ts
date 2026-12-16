import { api, response } from '../http/api.js'
import { queryValues } from '../http/query.js'

export default api(['GET'], async (ctx, data, call) => {
  const { search } = ctx.models.blogPublic
  const { query } = search.inputSchema.shape
  const input = search.inputSchema
    .omit({ query: true })
    .extend({ q: query })
    .parse(queryValues(data.rawQuery, ['limit']))
  const { items } = await search({ query: input.q, limit: input.limit }, call)
  return response(200, {
    items: items.map(({ id, title, slug, summary, publishedAt }) => ({
      id,
      title,
      slug,
      summary,
      publishedAt: publishedAt.toISOString(),
    })),
  })
})
