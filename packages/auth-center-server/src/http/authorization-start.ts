import { authContinueLocation, type WebAuthorizationInput } from '@9z/auth-center-shared'
import { AuthorizationScene, mcpLocation } from '@9z/auth-center-shared/scene'
import { type FieldValues, joinCookieHeaders, type PageControllerResponse, type ViewRequest } from '@9z/gateway-shared'
import { defineService, type InferService } from '@ainess/framework'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '../models/web-authorization.model.js'

export type AuthorizationStartHandler = (
  ctx: Context,
  request: ViewRequest,
  signal: AbortSignal,
) => Promise<PageControllerResponse>

export type LoginEntry = {
  path: string
  submitPath: string
  location(challenge: string, returnTo: string): string
}

export function createAuthorizationStarts(handlers: Readonly<Record<string, AuthorizationStartHandler>>) {
  const byScene = new Map(Object.entries(handlers))
  return defineService('authorizationStarts', {
    setup: () => ({ get: (scene: string) => byScene.get(scene) }),
  })
}

export function webAuthorizationInput(headers: FieldValues, returnTo?: string): WebAuthorizationInput<'check'> {
  return { scene: AuthorizationScene.Web, params: { returnTo }, cookie: joinCookieHeaders(headers.cookie) }
}

export function createWebAuthorizationStart(loginEntry: LoginEntry): AuthorizationStartHandler {
  return async (ctx, request, signal) => {
    const input = webAuthorizationInput(request.headers, request.rawQuery.returnTo?.[0] || undefined)
    const result = await ctx.models.webAuthorization.start(input, { caller: null, signal })
    if (result.kind === 'ready') {
      return {
        status: 302,
        location: authContinueLocation(result.returnTo),
        headers: { 'cache-control': ['no-store'] },
      }
    }

    const { challenge, returnTo } = result.flow
    return {
      status: 302,
      location: loginEntry.location(challenge, returnTo),
      headers: { 'cache-control': ['no-store'], 'set-cookie': result.response.headers['set-cookie'] },
    }
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly authorizationStarts: InferService<ReturnType<typeof createAuthorizationStarts>>
  }
}
export function mcpPageInput(request: ViewRequest) {
  const refs = request.rawQuery.request
  return { ref: refs?.length === 1 ? refs[0] : '', cookie: joinCookieHeaders(request.headers.cookie) }
}
export function createMcpStart(loginEntry: LoginEntry): AuthorizationStartHandler {
  return async (ctx, request, signal) => {
    const input = mcpPageInput(request)
    const result = await ctx.models.oauth.start(input, { caller: null, signal })
    const location =
      result.kind === 'ready'
        ? mcpLocation('continue', input.ref)
        : loginEntry.location(result.flow.challenge, result.flow.returnTo)
    return {
      status: 302,
      location,
      headers: {
        'cache-control': ['no-store'],
        ...(result.kind === 'login_required' && { 'set-cookie': result.response.headers['set-cookie'] }),
      },
    }
  }
}
