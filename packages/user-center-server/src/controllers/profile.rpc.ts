import { allowsSameOriginRequest, joinCookieHeaders } from '@9z/gateway-shared'
import { z } from 'zod'
import { authorizationClient } from '../clients/authorization-client.js'
import { accountSubmission, respond } from '../http/account-route.js'
import { profileFields } from '../models/account.model.js'

const editSchema = profileFields.extend({ expectedUserId: z.uuid() })

export default accountSubmission('profile', async (ctx, { body, headers }, call) => {
  if (!allowsSameOriginRequest(headers)) return respond(403, { error: '请从站内发起修改请求。' })
  const cookie = joinCookieHeaders(headers.cookie)
  const identity = cookie && (await authorizationClient(ctx.micro, call.signal)('identity', { cookie }))
  if (!identity) return respond(401, { error: '请登录后修改个人信息。' })
  const { expectedUserId, ...input } = editSchema.parse(body)
  if (expectedUserId !== identity.userId) return respond(409, { error: '登录账号已更换，请重新加载资料。' })
  await ctx.models.userAccount.updateProfile({ ...input, userId: identity.userId }, call)
  return respond(200, { ok: true })
})
