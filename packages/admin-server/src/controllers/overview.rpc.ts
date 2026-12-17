import { homeLayoutSchema, saveHomeLayout } from '@9z/home-shared'
import { adminNavigationService, adminOverviewPath } from '@9z/admin-shared'
import { allowsSameOriginRequest, definePublicHOMController, encodeHomResponse } from '@9z/gateway-shared'
import { RpcMode } from '@ainess/rpc'
import { adminAccess } from '../http/admin-page-access.js'

function failure(status: number, error: string) {
  return encodeHomResponse({
    status,
    body: { error },
    headers: { 'cache-control': ['no-store'], ...(status === 405 && { allow: ['PUT'] }) },
  })
}

export default definePublicHOMController(ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    if (data.namespace !== adminNavigationService || data.path !== adminOverviewPath)
      return failure(404, '页面不存在。')
    if (data.method !== 'PUT') return failure(405, '请使用 PUT。')
    if (data.headers.authorization !== undefined) return failure(401, '请使用网页登录。')
    if (!allowsSameOriginRequest(data.headers)) return failure(403, '请从站内提交更改。')
    const denied = await adminAccess(ctx.micro, data.headers.cookie, signal)
    if (denied) return failure(denied, denied === 401 ? '请重新登录。' : '需要超级管理员权限。')
    const layout = homeLayoutSchema.safeParse(data.body)
    if (!layout.success) return failure(400, '请检查首页内容。')
    const result = await saveHomeLayout(ctx.micro, layout.data, { signal })
    if ('error' in result)
      return result.error === 'conflict'
        ? failure(409, '首页已有更新，请刷新页面后重新编辑。')
        : failure(400, '所选服务区块未发布，请刷新后重新选择。')
    return encodeHomResponse({ status: 200, body: result, headers: { 'cache-control': ['no-store'] } })
  },
}))
