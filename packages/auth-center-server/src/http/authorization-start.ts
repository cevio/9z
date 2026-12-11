import { authContinueLocation, webAuthorizationInputs } from '@9z/auth-center-shared'
import { AuthorizationScene } from '@9z/auth-center-shared/scene'
import { joinCookieHeaders, type PageControllerResponse, type ViewRequest } from '@9z/gateway-shared'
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

export function createWebAuthorizationStart(loginEntry: LoginEntry): AuthorizationStartHandler {
  return async (ctx, request, signal) => {
    const input = webAuthorizationInputs.check.parse({
      scene: AuthorizationScene.Web,
      params: { returnTo: request.rawQuery.returnTo?.[0] || undefined },
      cookie: joinCookieHeaders(request.headers.cookie),
    })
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
