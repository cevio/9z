import { adminPagePath, listAdminNavigation } from '@9z/admin-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { definePageController, type PageErrorRenderer, type FieldValues } from '@9z/gateway-shared'
import { optionalFrontNavigation, resolveHome } from '@9z/home-shared'
import { siteDefaults } from '@9z/home-shared/site'
import { readSidebarOpen } from '@9z/ui-shared/sidebar-cookie'
import { getUserAccount, isSuperAdmin } from '@9z/user-center-shared/users'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { ResourcesError } from '../models/errors.js'
import { managementPath, pages, resource, type Menu } from '../protocol/routes.js'
import { listResourcesInputSchema, MAX_PROJECT_CATEGORIES } from '../protocol/schema.js'
import type { DirectoryData, DirectoryPage, ManagementInput, ResourcesInitial } from '../protocol/views.js'
import { identity, type Call, statuses } from './api.js'
import type {} from '../services/resource-view.service.js'

function render(ctx: Context, signal: AbortSignal, status: number, input: ResourcesInitial | ManagementInput) {
  const management = 'directory' in input
  const { target, render } = management ? ctx.resourceView.management : ctx.resourceView.directory
  return { status, target, openStream: () => render({ target, identifierPrefix: '0', input, context: null, signal }) }
}
function one(values: string[] | undefined) {
  return values?.length === 1 ? values[0] : values
}
function number(values: string[] | undefined) {
  const value = one(values)
  return typeof value === 'string' && /^[1-9]\d{0,4}$/u.test(value) ? Number(value) : value
}
async function publicPage(ctx: Context, signal: AbortSignal, page: DirectoryPage) {
  const site = await resolveHome(ctx.micro, { signal })
    .then(home => home.site)
    .catch(error => {
      signal.throwIfAborted()
      if (!(error instanceof RpcError)) throw error
      return { ...siteDefaults, ...ctx.siteBrand.current }
    })
  return render(ctx, signal, 200, { ...page, site })
}
export const scopedPage = definePageController(ctx => async ({ data, signal }) => {
  const [prefix, project, category, ...rest] = data.path.split('/')
  if (data.namespace !== resource || prefix !== 'view' || rest.length || !['GET', 'HEAD'].includes(data.method))
    return { status: 404 }
  const { q, page, size } = data.rawQuery
  const params = { project, query: one(q) }
  const model = ctx.models.resourceDirectory
  const call = { caller: null, signal }
  if (category === undefined) {
    const input = model.project.inputSchema.safeParse(params)
    if (!input.success) return { status: 404 }
    return publicPage(ctx, signal, { status: 'project', data: await model.project(input.data, call) })
  }
  const input = model.category.inputSchema.safeParse({ ...params, category, page: number(page), size: number(size) })
  if (!input.success) return { status: 404 }
  return publicPage(ctx, signal, { status: 'category', data: await model.category(input.data, call) })
})

const filters = listResourcesInputSchema.partial({ projectId: true })
async function managementData(
  ctx: Context,
  menu: Menu,
  target: string,
  raw: FieldValues,
  call: Call,
): Promise<DirectoryData> {
  const {
    page,
    size,
    categoryId,
    query,
    projectId: requested,
  } = filters.parse({
    page: number(raw.page),
    size: number(raw.limit),
    projectId: one(raw.projectId),
    categoryId: one(raw.categoryId),
    query: one(raw.q),
  })
  const model = ctx.models.resourceManagement
  const base = { menu, superAdmin: isSuperAdmin(call.caller.level), query, target }
  if (menu === 'groups') {
    if (requested) await model.readGroup({ id: requested }, call)
    const list = await model.listGroups({ page, size }, call)
    return { ...base, groups: list.items, categories: [], list }
  }
  const groups = await model.groupOptions(null, call)
  const projectId = requested ?? groups[0]?.id
  if (!projectId) return { ...base, groups, categories: [], list: { page, size, total: 0, items: [] } }
  if (!groups.some(group => group.id === projectId)) throw new ResourcesError('FORBIDDEN')
  const categories = (await model.listCategories({ projectId, page: 1, size: MAX_PROJECT_CATEGORIES }, call)).items
  const list =
    menu === 'categories'
      ? { items: categories.slice((page - 1) * size, page * size), page, size, total: categories.length }
      : await model.listEntries({ projectId, categoryId, page, size, query }, call)
  return { ...base, groups, categories, projectId, categoryId, list }
}
export function managementPage(menu: Menu) {
  const path = managementPath(menu)
  const activePath = adminPagePath(resource, path)
  return definePageController(ctx => async ({ data, signal }) => {
    if (
      data.namespace !== resource ||
      data.path !== path ||
      data.requestTarget.split('?')[0] !== activePath ||
      !['GET', 'HEAD'].includes(data.method)
    )
      return { status: 404 }
    const user = await identity(ctx, data, signal)
    const login = {
      status: 302 as const,
      location: authStartLocation(AuthorizationScene.Web, data.requestTarget),
      headers: { 'cache-control': ['no-store'] as ['no-store'] },
    }
    if (!user) return login
    const [account, navigation] = await Promise.all([
      getUserAccount(ctx.micro, user.cookie, { signal }),
      listAdminNavigation(ctx.micro, { signal }),
    ])
    if (!account) return login
    if (
      !navigation
        .find(item => item.namespace === resource)
        ?.entries.some(item => 'children' in item && item.children.some(child => child.path === path))
    )
      return { status: 404 }
    const directory = await managementData(ctx, menu, data.requestTarget, data.rawQuery, {
      caller: user.caller,
      signal,
    })
    const frontNavigation = await optionalFrontNavigation(ctx.micro, { signal })
    return render(ctx, signal, 200, {
      directory,
      shell: {
        account,
        navigation,
        frontNavigation,
        activePath,
        siteName: ctx.siteBrand.current.name,
        sidebarOpen: readSidebarOpen(user.cookie),
        title: pages[menu],
      },
    })
  })
}
export const pageError: PageErrorRenderer =
  ctx =>
  ({ status, cause }, { data, signal }) => {
    if (cause instanceof ResourcesError) status = statuses[cause.code]
    if (data.path.startsWith('manage/')) {
      if (cause instanceof z.ZodError) return { status: 400 }
      if (status === 403 || status === 404 || status === 400 || status === 413) return { status }
      ctx.logger.error('Resource management page unavailable', cause instanceof Error ? cause.name : 'unknown')
      const { target, render } = ctx.resourceView.management
      return {
        status,
        target,
        openStream: () => render({ target, identifierPrefix: '0', input: { error: status }, context: null, signal }),
      }
    }
    if (status >= 500) ctx.logger.error('Resource page unavailable', cause instanceof Error ? cause.name : 'unknown')
    return render(ctx, signal, status, { status: status === 404 ? 'missing' : 'unavailable' })
  }
