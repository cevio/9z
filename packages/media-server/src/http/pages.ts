import { adminPagePath, listAdminNavigation } from '@9z/admin-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { definePageController, type PageErrorRenderer, type PageControllerResponse } from '@9z/gateway-shared'
import { homeLinks, homeMemberAccount, optionalFrontNavigation } from '@9z/home-shared'
import { readSidebarOpen } from '@9z/ui-shared/sidebar-cookie'
import { getUserAccount, isSuperAdmin } from '@9z/user-center-shared/users'
import type { Context } from '@deepseek-ai/cordis'
import { MediaError, requireSuperAdmin } from '../models/access.js'
import { pages, media, managementPath, viewPath, sectionKind, type Section, type Menu } from '../protocol/routes.js'
import type { FrontInput, BackInput } from '../protocol/views.js'
import type {} from '../services/media-view.service.js'
import { identity, failure, queryId } from './api.js'
import { uploadsPage, accessPage } from './management.js'

function render(ctx: Context, signal: AbortSignal, input: FrontInput | BackInput): PageControllerResponse {
  const { target, render } = 'shell' in input ? ctx.mediaView.management : ctx.mediaView.library
  return {
    status: 'error' in input ? input.error : 200,
    target,
    openStream: () => render({ target, identifierPrefix: '0', input, context: null, signal }),
  }
}
function backend(name: Section | Menu): name is Menu {
  return Object.hasOwn(pages, name)
}
export function page(name: Section | Menu) {
  const path = backend(name) ? managementPath(name) : name
  const activePath = backend(name) ? adminPagePath(media, path) : viewPath(name)
  return definePageController(ctx => async ({ data, signal }) => {
    if (
      data.namespace !== media ||
      data.path !== path ||
      data.requestTarget.split('?')[0] !== activePath ||
      !['GET', 'HEAD'].includes(data.method)
    )
      return { status: 404 }
    const login = {
      status: 302 as const,
      location: authStartLocation(AuthorizationScene.Web, data.requestTarget),
      headers: { 'cache-control': ['no-store'] as ['no-store'] },
    }
    const session = await identity(ctx, data, signal)
    if (!session) return login
    const { caller, cookie } = session
    const siteName = ctx.siteBrand.current.name
    const [account, frontNavigation] = await Promise.all([
      getUserAccount(ctx.micro, cookie, { signal }),
      optionalFrontNavigation(ctx.micro, { signal }),
    ])
    if (!account) return login
    const model = ctx.models.mediaLibrary
    try {
      if (backend(name)) {
        requireSuperAdmin(caller)
        const navigation = await listAdminNavigation(ctx.micro, { signal })
        if (
          !navigation
            .find(n => n.namespace === media)
            ?.entries.some(e => 'children' in e && e.children.some(c => c.path === path))
        )
          return { status: 404 }
        const content =
          name === 'access'
            ? ({ menu: name, initial: await accessPage(ctx, session, {}) } as const)
            : ({ menu: name, initial: await uploadsPage(ctx, session, {}) } as const)
        const shell = {
          navigation,
          frontNavigation,
          activePath,
          account,
          siteName,
          sidebarOpen: readSidebarOpen(cookie),
          title: pages[name],
        }
        return render(ctx, signal, { shell, access: caller, ...content })
      }
      const call = { caller, signal }
      await model.access({}, call)
      const tagId = Object.keys(data.rawQuery).length ? queryId(data).id : undefined
      if (tagId && name !== 'tags') throw new MediaError(400, '无效页面参数')
      const directory = name === 'tags' && !tagId
      const [list, tags, uploads] = await Promise.all([
        name === 'upload' || directory
          ? { items: [], nextCursor: null }
          : model.list({ kind: sectionKind(name), tagId }, call),
        name === 'upload' ? [] : directory ? model.directory({}, call) : model.tags({}, call),
        name === 'upload' ? model.uploads({}, call) : [],
      ])
      return render(ctx, signal, {
        section: name,
        tagId,
        access: caller,
        adminHref: isSuperAdmin(caller.level) ? adminPagePath(media, managementPath('uploads')) : undefined,
        account: homeMemberAccount(account),
        links: homeLinks(frontNavigation),
        siteName,
        list,
        tags,
        uploads,
      })
    } catch (error) {
      const { status } = failure(ctx, error, signal)
      return render(ctx, signal, {
        error: status,
        siteName,
        admin: backend(name),
        account: homeMemberAccount(account),
        links: homeLinks(frontNavigation),
      })
    }
  })
}
export const pageError: PageErrorRenderer =
  ctx =>
  ({ cause, status }, { signal }) =>
    render(ctx, signal, {
      error: cause ? failure(ctx, cause, signal).status : status,
      siteName: ctx.siteBrand.current.name,
      links: [],
    })
