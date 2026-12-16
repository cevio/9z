import { requestAuthorization } from '@9z/auth-center-shared'
import { joinCookieHeaders, type GatewayRequest } from '@9z/gateway-shared'
import { getUserAdminStatus, getUserProfile } from '@9z/user-center-shared/users'
import type { Context } from '@deepseek-ai/cordis'
import type { CommentSnapshot } from '../models/interactions.js'
import { BlogError, existing, type Viewer } from '../models/operations.js'

export async function viewer(
  { micro }: Context,
  data: GatewayRequest,
  signal: AbortSignal,
  admin = false,
): Promise<Viewer> {
  const cookie = joinCookieHeaders(data.headers.cookie)
  const userAgent = data.headers['user-agent']?.[0]?.slice(0, 1024)
  if (!cookie) return { userAgent }
  try {
    const result = await requestAuthorization(micro, 'identity', { cookie }, signal)
    if (!result.ok) return { unavailable: true }
    const userId = result.value?.userId
    if (!userId) return { userAgent }
    return { userId, userAgent, ...(admin && { isAdmin: await getUserAdminStatus(micro, userId, { signal }) }) }
  } catch {
    signal.throwIfAborted()
    if (admin) throw new BlogError('unavailable')
    return { unavailable: true }
  }
}

export async function authors(ctx: Context, rows: readonly { userId: string }[], signal: AbortSignal) {
  const profiles = await Promise.all(
    [...new Set(rows.map(row => row.userId))].map(async id => {
      const profile = await getUserProfile(ctx.micro, { userId: id }, { signal }).catch(() => {
        signal.throwIfAborted()
        ctx.logger.warn('Unable to load a comment author')
        return null
      })
      return [
        id,
        {
          id,
          displayName: profile?.nick_name ?? null,
          avatar: profile?.avatar_url ?? null,
          homepage: profile?.website_url ?? null,
          bio: profile?.bio ?? null,
        },
      ] as const
    }),
  )
  const byId = new Map(profiles)
  return ({ userId, ...comment }: CommentSnapshot) => ({ ...comment, user: existing(byId.get(userId)) })
}
