import { z } from 'zod'
import { encodeJson } from '@9z/gateway-shared'
import { rpcPayloadLimit } from '@ainess/rpc'
import { entrySlug, id, order } from '../protocol/inputs.js'
import { authors } from '../http/viewer.js'
import { api, response } from '../http/api.js'
import { queryValues } from '../http/query.js'

const slugQuery = z.strictObject({ slug: entrySlug })

export default api(['GET', 'POST'], async (ctx, data, call) => {
  const read = ctx.models.blogPublic
  const query = queryValues(data.rawQuery, ['limit'])
  if (data.method === 'POST') {
    const { slug } = slugQuery.parse(query)
    const { content } = read.createComment.inputSchema.pick({ content: true }).parse(data.body)
    const comment = await read.createComment({ postSlug: slug, content }, call)
    const project = await authors(ctx, [comment], call.signal)
    return response(201, project(comment))
  }
  const { slug, ...values } = slugQuery
    .extend({ order, cursor: id.optional(), limit: read.listComments.inputSchema.shape.limit })
    .parse(query)
  const page = await read.listComments({ ...values, postSlug: slug }, call)
  const project = await authors(ctx, page.items, call.signal)
  const items = page.items.map(project)
  // Reserve the envelope before adding comments. The next cursor always refers to the last item returned.
  let bytes = encodeJson({
    status: 200,
    body: { items: [], nextCursor: page.nextCursor ?? '0'.repeat(36) },
    headers: { 'cache-control': ['no-store'] },
  }).byteLength
  for (const [index, item] of items.entries()) {
    bytes += encodeJson(item).byteLength + 1
    if (bytes > rpcPayloadLimit())
      return response(200, { items: items.slice(0, index), nextCursor: items[index - 1].id })
  }
  return response(200, { items, nextCursor: page.nextCursor })
})
