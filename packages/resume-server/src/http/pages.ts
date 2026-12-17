import { adminPagePath, listAdminNavigation } from '@9z/admin-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { definePageController, joinCookieHeaders, type PageErrorRenderer } from '@9z/gateway-shared'
import { optionalFrontNavigation, resolveHomeAccount } from '@9z/home-shared'
import { readSidebarOpen } from '@9z/ui-shared/sidebar-cookie'
import { getUserAccount } from '@9z/user-center-shared/users'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { ResumeError } from '../models/errors.js'
import { resumeCodeSchema, sharesFilter } from '../protocol/contracts.js'
import { resume, managementPath, pages, type Menu } from '../protocol/routes.js'
import type { PageInput } from '../protocol/views.js'
import { identity, workspaceKey } from './identity.js'
import { adminList } from './management.js'
import type {} from '../services/resume-view.service.js'

function render(ctx: Context, input: PageInput, signal: AbortSignal) {
  const { target, render } = ctx.resumeView
  return {
    title: input.page === 'manage' ? `${pages[input.menu]} · 简历` : '个人简历',
    status: input.page === 'error' ? input.status : 200,
    target,
    openStream: () => render({ target, input, identifierPrefix: '0', context: null, signal }),
  }
}
const login = (target: string) => ({
  status: 302 as const,
  location: authStartLocation(AuthorizationScene.Web, target),
  headers: { 'cache-control': ['no-store'] as ['no-store'] },
})
export function ownerPage(page: 'edit' | 'preview') {
  return definePageController(ctx => async ({ data, signal }) => {
    if (data.namespace !== resume || data.path !== page || !['GET', 'HEAD'].includes(data.method))
      return { status: 404 }
    const caller = await identity(ctx, data, signal)
    if (!caller) return login(data.requestTarget)
    const [result, account] = await Promise.all([
      ctx.models.resumes.read({}, { caller, signal }),
      resolveHomeAccount(ctx.micro, joinCookieHeaders(data.headers.cookie), { signal }),
    ])
    return render(ctx, { page, record: result.resume, account, workspaceKey: workspaceKey(caller.userId) }, signal)
  })
}

export const scopedPage = definePageController(ctx => async ({ data, signal }) => {
  if (data.namespace !== resume || !data.path.startsWith('view/') || !['GET', 'HEAD'].includes(data.method))
    return { status: 404 }
  const code = data.path.slice(5)
  if (!resumeCodeSchema.safeParse(code).success) return render(ctx, { page: 'error', status: 404 }, signal)
  const share = await ctx.models.resumes.readShare({ code }, { caller: null, signal })
  return render(ctx, { page: 'read', share, code }, signal)
})

export function managementPage(menu: Menu) {
  const path = managementPath(menu)
  const activePath = adminPagePath(resume, path)
  return definePageController(ctx => async ({ data, signal }) => {
    if (
      data.namespace !== resume ||
      data.path !== path ||
      data.requestTarget.split('?')[0] !== activePath ||
      !['GET', 'HEAD'].includes(data.method)
    )
      return { status: 404 }
    const caller = await identity(ctx, data, signal, true)
    if (!caller) return login(data.requestTarget)
    if (!caller.isSuperAdmin) return { status: 403 }
    const cookie = joinCookieHeaders(data.headers.cookie)
    const [navigation, frontNavigation, account] = await Promise.all([
      listAdminNavigation(ctx.micro, { signal }),
      optionalFrontNavigation(ctx.micro, { signal }),
      getUserAccount(ctx.micro, cookie, { signal }),
    ])
    if (!account) return login(data.requestTarget)
    if (
      !navigation
        .find(row => row.namespace === resume)
        ?.entries.some(entry => 'children' in entry && entry.children.some(item => item.path === path))
    )
      return { status: 404 }
    const filter = sharesFilter.safeParse({
      page: 1,
      resumeId: menu === 'shares' ? data.rawQuery.resumeId?.[0] : undefined,
    })
    if (!filter.success) return { status: 400 }
    const { resumeId } = filter.data
    const list = await adminList(
      { ctx, signal, caller, cookie },
      resumeId ? { page: 1, resumeId } : { page: 1 },
      menu === 'shares',
    )
    return render(
      ctx,
      {
        page: 'manage',
        menu,
        list,
        resumeId,
        shell: {
          siteName: ctx.siteBrand.current.name,
          account,
          activePath,
          title: pages[menu],
          navigation,
          frontNavigation,
          sidebarOpen: readSidebarOpen(cookie),
        },
      },
      signal,
    )
  })
}
export const pageError: PageErrorRenderer =
  ctx =>
  ({ cause, status }, { signal }) => {
    if (cause instanceof z.ZodError) status = 503
    if (cause instanceof ResumeError) status = cause.kind === 'not-found' ? 404 : cause.kind === 'forbidden' ? 403 : 503
    return render(ctx, { page: 'error', status }, signal)
  }
