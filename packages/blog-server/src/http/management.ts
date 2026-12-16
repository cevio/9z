import { adminPagePath, listAdminNavigation } from '@9z/admin-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { definePageController, type FieldValues, joinCookieHeaders, type PageCall } from '@9z/gateway-shared'
import { getUserAccount } from '@9z/user-center-shared/users'
import type { ModelOperation } from '@ainess/model'
import type { byId } from '../protocol/inputs.js'
import { queryValues } from './query.js'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { blog, blogTitle, destination, managePath, resources, type Resource } from '../protocol/routes.js'
import { BlogError, type Viewer } from '../models/operations.js'
import type { ManagementData, ManagementProblem } from '../protocol/views.js'
import { viewer } from './viewer.js'

export interface ManagementRequest {
  models: Context['models']
  data: PageCall['data']
  call: { caller: Viewer; signal: AbortSignal }
}

export async function managementRecords<S extends z.ZodType, Page, Item>(
  { list, read }: { list: ModelOperation<S, Viewer, Page>; read: ModelOperation<typeof byId, Viewer, Item> },
  raw: FieldValues,
  call: ManagementRequest['call'],
  normalize?: (filters: Record<string, unknown>) => Record<string, unknown>,
) {
  const { id, ...filters } = queryValues(raw, ['limit'])
  const key = id === undefined ? null : read.inputSchema.parse({ id })
  const input = list.inputSchema.parse(normalize ? normalize(filters) : filters)
  const [page, item] = await Promise.all([list(input, call), key ? read(key, call) : null])
  return { ...page, item }
}

export function managementPage<R extends Resource>(
  resource: R,
  load: (input: ManagementRequest) => Promise<Extract<ManagementData, { resource: R }>>,
) {
  const path = managePath(resource)
  const activePath = adminPagePath(blog, path)
  return definePageController(ctx => async request => {
    const { data, signal } = request
    if (
      data.namespace !== blog ||
      data.path !== path ||
      data.requestTarget.split('?', 1)[0] !== activePath ||
      !['GET', 'HEAD'].includes(data.method)
    )
      return { status: 404 }
    const caller = await viewer(ctx, data, signal, true)
    const login = {
      status: 302 as const,
      location: authStartLocation(AuthorizationScene.Web, data.requestTarget),
      headers: { 'cache-control': ['no-store'] as ['no-store'] },
    }
    if (caller?.unavailable) throw new BlogError('unavailable')
    if (!caller?.userId) return login
    if (!caller.isAdmin) return { status: 403 }
    const account = await getUserAccount(ctx.micro, joinCookieHeaders(data.headers.cookie), { signal })
    if (!account) return login
    const navigation = await listAdminNavigation(ctx.micro, { signal })
    const published = navigation
      .find(row => row.namespace === blog)
      ?.entries.some(entry =>
        'children' in entry ? entry.children.some(child => child.path === path) : entry.path === path,
      )
    if (!published) return { status: 404 }
    let content: ManagementData | ManagementProblem
    let status = 200
    try {
      content = await load({ models: ctx.models, data, call: { caller, signal } })
    } catch (error) {
      if (error instanceof BlogError && error.code === 'cursor') {
        status = 400
        content = {
          error: '分页位置已失效，请从第一批重新查看。',
          recovery: destination(data.requestTarget, { cursor: undefined, id: undefined }),
        }
      } else if (error instanceof z.ZodError || (error instanceof BlogError && error.code === 'invalid')) {
        status = 400
        content = { error: '筛选条件或记录 ID 无效。', recovery: activePath }
      } else if (error instanceof BlogError && error.code === 'missing') {
        status = 404
        content = {
          error: '记录不存在或已被删除。',
          recovery: destination(data.requestTarget, { id: undefined }),
        }
      } else {
        throw error
      }
    }
    const { target, render } = ctx.blogView.manage
    const input = {
      navigation,
      content,
      activePath,
      account,
      title: resources[resource],
      requestTarget: data.requestTarget,
    }
    return {
      status,
      title: `${input.title} · ${blogTitle}`,
      target,
      openStream: () => render({ target, input, context: null, identifierPrefix: '0', signal }),
    }
  })
}
