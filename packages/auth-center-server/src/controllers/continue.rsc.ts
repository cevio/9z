import { pageTitle } from '@9z/home-shared/site'
import { definePageController } from '@9z/gateway-shared'
import { webAuthorizationInput, mcpPageInput } from '../http/authorization-start.js'
import type {} from '../models/web-authorization.model.js'
import { AuthorizationError } from '../protocol/authorization-error.js'
import { authCenter } from '@9z/auth-center-shared'
import { AuthorizationScene, mcpLocation, authStartLocation } from '@9z/auth-center-shared/scene'
import type {} from '../services/continuation-view.service.js'

export default definePageController(ctx => async ({ data: request, signal }) => {
  if (request.namespace !== authCenter || request.path !== 'continue') return { status: 404 }

  try {
    if (request.rawQuery.scene) {
      if (request.rawQuery.scene.length !== 1 || request.rawQuery.scene[0] !== AuthorizationScene.MCP)
        return { status: 400 }
      const input = mcpPageInput(request)
      const view = await ctx.models.oauth.display(input, { caller: null, signal })
      if (['frame', 'iframe', 'object', 'embed'].includes(request.headers['sec-fetch-dest']?.[0]))
        return { status: 403 }
      if (!view)
        return { status: 302, headers: { 'cache-control': ['no-store'] }, location: mcpLocation('start', input.ref) }
      const { target, render } = ctx.continuationView
      return {
        status: 200,
        title: pageTitle(ctx.siteBrand.current, '确认授权'),
        target,
        openStream: () => render({ target, input: { consent: view }, context: null, identifierPrefix: '0', signal }),
      }
    }
    const input = webAuthorizationInput(request.headers, request.rawQuery.returnTo?.[0] || undefined)
    const result = await ctx.models.webAuthorization.resolveContinuation(input, { caller: null, signal })
    if (result.kind === 'login_required') {
      return {
        status: 302,
        location: authStartLocation(AuthorizationScene.Web, result.params.returnTo),
        headers: { 'cache-control': ['no-store'] },
      }
    }
    const { target, render } = ctx.continuationView
    return {
      status: 200,
      title: pageTitle(ctx.siteBrand.current, '已登录'),
      target,
      openStream: () =>
        render({
          target,
          input: { ...result.view, siteName: ctx.siteBrand.current.name },
          context: null,
          identifierPrefix: '0',
          signal,
        }),
    }
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 400) return { status: 404 }
    throw error
  }
})
