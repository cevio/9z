import { api, response } from '../http/api.js'
import { queryValues } from '../http/query.js'

export default api(['PUT', 'DELETE'], async (ctx, data, call) => {
  if (data.upload || data.body !== undefined) return response(400, { error: 'invalid' })
  const { setLiked } = ctx.models.blogPublic
  const query = setLiked.inputSchema.pick({ slug: true }).parse(queryValues(data.rawQuery))
  const result = await setLiked({ slug: query.slug, liked: data.method === 'PUT' }, call)
  return response(200, result)
})
