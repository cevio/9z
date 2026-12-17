import { createHash } from 'node:crypto'
import { workspaceTag } from '../protocol/contracts.js'
import { requestAuthorization } from '@9z/auth-center-shared'
import { joinCookieHeaders, type GatewayRequest } from '@9z/gateway-shared'
import { getUserLevel, isSuperAdmin } from '@9z/user-center-shared/users'
import type { Context } from '@deepseek-ai/cordis'
import { ResumeError, workspaceChanged } from '../models/errors.js'
import type { Identity } from '../models/resume.model.js'

export const workspaceKey = (userId: string) => createHash('sha256').update(userId).digest('base64url')

export function expectedRecord(userId: string, tags?: string[]) {
  if (!tags) return undefined
  const tag = tags[0]
  if (tags.length !== 1) workspaceChanged()
  const id = tag.slice(tag.indexOf(':') + 1, -1)
  if (tag !== workspaceTag(workspaceKey(userId), id)) workspaceChanged()
  return id || null
}

export async function identity(
  ctx: Context,
  data: GatewayRequest,
  signal: AbortSignal,
  admin = false,
): Promise<Identity> {
  const cookie = joinCookieHeaders(data.headers.cookie)
  if (!cookie) return null
  const result = await requestAuthorization(ctx.micro, 'identity', { cookie }, signal)
  if (!result.ok) throw new ResumeError('unavailable', '暂时无法验证登录状态')
  const userId = result.value?.userId
  if (!userId) return null
  return { userId, isSuperAdmin: admin && isSuperAdmin(await getUserLevel(ctx.micro, userId, { signal })) }
}
