import { homeControllers } from '@9z/home-shared/publisher'
import type { Context } from '@deepseek-ai/cordis'
import { getUserLevel } from '@9z/user-center-shared/users'
import { MediaError } from '../models/access.js'
import { galleries } from '../protocol/configs.js'
import { apiPath } from '../protocol/routes.js'

async function eligible(ctx: Context, userId: string, signal?: AbortSignal) {
  const level = await getUserLevel(ctx.micro, userId, { signal })
  if (level === null) return false
  try {
    await ctx.models.mediaLibrary.access({}, { caller: { userId, level }, signal })
    return true
  } catch (error) {
    if (error instanceof MediaError && error.status === 403) return false
    throw error
  }
}

export const home = homeControllers(
  ctx => ctx.mediaView.home,
  async (ctx, id, signal) => {
    const kind = id === galleries.image.id ? 'image' : id === galleries.video.id ? 'video' : null
    if (!kind) return null
    const library = ctx.models.mediaLibrary
    const { limit, pages } = await library.featured({ kind }, { caller: null, signal })
    const access = new Map<string, Promise<boolean>>()
    const items: { src: string }[] = []
    for await (const rows of pages) {
      const allowed = await Promise.all(
        rows.map(({ owner }) => {
          const cached = access.get(owner)
          if (cached) return cached
          const result = eligible(ctx, owner, signal)
          access.set(owner, result)
          return result
        }),
      )
      const visible = rows.filter((_, index) => allowed[index]).slice(0, limit - items.length)
      items.push(...visible.map(row => ({ src: apiPath('public', row.shareId) })))
      if (items.length === limit) break
    }
    return { title: galleries[kind].title, data: { kind: 'gallery', format: kind, items } }
  },
)
