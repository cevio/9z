import { AuthorizationError } from '../protocol/authorization-error.js'
import { authContinueLocation, authContinuePath } from '../protocol/authorization-protocol.js'
import { AuthorizationScene, authStartPath } from '../protocol/authorization-scene.js'
import { WEB_FLOW_AGE } from '../stores/web-store.js'
import {
  type AuthorizationRequest,
  type AuthorizationResponse,
  BaseAuthorizationAdapter,
  type CheckDecision,
  type ExecutionResult,
  type ResponseParts,
  type VerifiedIdentity,
} from './base-authorization-adapter.js'

const localOrigin = 'https://website.invalid'
export const sessionCookieName = '__Host-9z_session'
const flowCookiePaths = ['/-/api/user-center', '/-/user-center']
export const flowCookieName = (challenge: string) => `__Secure-9z_flow-${challenge}`

export function readCookie(headers: Headers, name: string) {
  const prefix = `${name}=`
  const cookies = headers.get('cookie')?.split(';') ?? []
  return cookies
    .map(value => value.trim())
    .find(value => value.startsWith(prefix))
    ?.slice(prefix.length)
}

export function flowCookies(challenge: string, value: string, age = WEB_FLOW_AGE) {
  return flowCookiePaths.map(
    path => `${flowCookieName(challenge)}=${value}; Path=${path}; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`,
  )
}

function sessionCookie(token: string, age: number) {
  return `${sessionCookieName}=${token}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`
}

type WebParams = { returnTo: string }
type WebState = { params: WebParams; identity: VerifiedIdentity | null }
type WebResult = ExecutionResult<AuthorizationScene.Web>

const maximumReturnToLength = 2048

function normalizeWebParams(input: unknown, intent: 'login' | 'logout'): WebParams {
  if (input === undefined) return { returnTo: '/' }
  if (
    typeof input !== 'object' ||
    input === null ||
    Array.isArray(input) ||
    Object.keys(input).some(key => key !== 'returnTo')
  ) {
    throw new AuthorizationError(400, '授权请求参数不正确。')
  }
  const { returnTo = '/' } = input as { returnTo?: unknown }
  if (
    typeof returnTo !== 'string' ||
    returnTo.length > maximumReturnToLength ||
    !returnTo.startsWith('/') ||
    returnTo.startsWith('//') ||
    [...returnTo].some(character => character === '\\' || character.charCodeAt(0) < 32 || character === '\u007f')
  ) {
    throw new AuthorizationError(400, '跳转地址必须是站内路径。')
  }
  const target = new URL(returnTo, localOrigin)
  if (target.origin !== localOrigin || target.pathname.startsWith('//')) {
    throw new AuthorizationError(400, '跳转地址必须是站内路径。')
  }
  const route = target.pathname.replace(/^\/~\//u, '/').replace(/\/+$/u, '')
  if (intent === 'login' && (route === '/user-center/login' || route === authContinuePath || route === authStartPath)) {
    return { returnTo: '/' }
  }
  const canonical = target.pathname + target.search + target.hash
  if (canonical.length > maximumReturnToLength) throw new AuthorizationError(400, '跳转地址必须是站内路径。')
  return { returnTo: canonical }
}

export class WebAuthorizationAdapter extends BaseAuthorizationAdapter<
  WebState,
  WebParams,
  AuthorizationScene.Web,
  WebResult
> {
  async logout({ headers, params }: AuthorizationRequest<AuthorizationScene.Web>): Promise<AuthorizationResponse> {
    const { returnTo } = normalizeWebParams(params, 'logout')
    const token = readCookie(headers, sessionCookieName)
    if (token) await this.services.revokeSession(token)
    return {
      status: 200,
      headers: { 'cache-control': ['no-store'], 'set-cookie': [sessionCookie('', 0)] },
      body: { ok: true, redirectTo: returnTo },
    }
  }

  protected async checkState({ headers, params }: AuthorizationRequest<AuthorizationScene.Web>): Promise<WebState> {
    const webParams = normalizeWebParams(params, 'login')
    const token = readCookie(headers, sessionCookieName)
    const identity = token ? await this.services.findSession(token) : null
    return { params: webParams, identity }
  }

  protected checkReturn({ params, identity }: WebState): CheckDecision<WebParams> {
    return identity ? { kind: 'ready', params, identity } : { kind: 'login_required', params }
  }

  protected applyInput(params: WebParams) {
    return { kind: AuthorizationScene.Web, data: params } as const
  }

  protected applyReturn(_params: WebParams, result: ExecutionResult<AuthorizationScene.Web>): WebResult {
    return result
  }

  protected responseReturn({ returnTo, session }: WebResult): ResponseParts {
    return {
      body: { ok: true, redirectTo: authContinueLocation(returnTo) },
      view: { href: returnTo },
      ...(session && { headers: { 'set-cookie': [sessionCookie(session.token, session.maxAge)] } }),
    }
  }
}
