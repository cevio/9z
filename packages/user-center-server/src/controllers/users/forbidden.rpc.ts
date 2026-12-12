import { allowsSameOriginRequest, joinCookieHeaders } from '@9z/gateway-shared'
import { userCenterUserForbiddenPath } from '@9z/user-center-shared'
import { authorizationClient } from '../../clients/authorization-client.js'
import { accountHOM, respond } from '../../http/account-route.js'
import { accountSchemas } from '../../models/account.model.js'

const inputSchema = accountSchemas.setForbidden.omit({ actorId: true })

export default accountHOM(userCenterUserForbiddenPath, 'PATCH', async (ctx, { body, headers }, call) => {
  if (!allowsSameOriginRequest(headers)) return respond(403, { error: '请从站内发起修改请求。' })
  const cookie = joinCookieHeaders(headers.cookie)
  const identity = cookie && (await authorizationClient(ctx.micro, call.signal)('identity', { cookie }))
  if (!identity) return respond(401, { error: '请登录后管理账号。' })
  const input = inputSchema.parse(body)
  await ctx.models.userAccount.setForbidden({ ...input, actorId: identity.userId }, call)
  return respond(200, { ok: true, forbidden: input.forbidden })
})
