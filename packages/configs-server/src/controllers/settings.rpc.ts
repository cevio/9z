import { configsService, settingsPath } from '@9z/configs-shared'
import {
  definePublicHOMController,
  encodeHomResponse,
  allowsSameOriginRequest,
  joinCookieHeaders,
} from '@9z/gateway-shared'
import { RpcMode } from '@ainess/rpc'
import { currentAdmin } from '../http/admin.js'
function error(status: number, error: string) {
  return encodeHomResponse({
    status,
    body: { error },
    headers: { 'cache-control': ['no-store'], ...(status === 405 && { allow: ['PUT'] }) },
  })
}
export default definePublicHOMController(ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    if (data.namespace !== configsService || data.path !== settingsPath) return error(404, '配置不存在。')
    if (data.method !== 'PUT') return error(405, '请使用 PUT。')
    if (data.headers.authorization !== undefined) return error(401, '请使用网页登录。')
    if (!allowsSameOriginRequest(data.headers)) return error(403, '请从站内提交更改。')
    const caller = await currentAdmin(ctx.micro, joinCookieHeaders(data.headers.cookie), signal)
    if (!caller) return error(401, '请重新登录。')
    if (!caller.isSuperAdmin) return error(403, '需要超级管理员权限。')
    const save = ctx.models.configDirectory.save
    const parsed = save.inputSchema.safeParse(data.body)
    if (!parsed.success) return error(400, '请检查配置内容。')
    const result = await save(parsed.data, { caller, signal })
    if ('error' in result) {
      if (result.error === 'conflict') return error(409, '这份配置已有更新，请保留修改内容后刷新页面。')
      if (result.error === 'missing') return error(404, '配置不存在。')
      return error(400, '请检查配置内容。')
    }
    return encodeHomResponse({ status: 200, body: result, headers: { 'cache-control': ['no-store'] } })
  },
}))
