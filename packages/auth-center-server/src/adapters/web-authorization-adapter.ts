import type { AuthorizationResponse, VerifiedIdentity, VerifiedLoginProof } from '@9z/auth-center-shared'
import { AuthorizationScene, authContinueLocation, authContinuePath, authStartPath } from '@9z/auth-center-shared/scene'
import { normalizeGatewayViewPath } from '@9z/gateway-shared/paths'
import { AuthorizationError, expiredLogin } from '../protocol/authorization-error.js'
import { type RedisWebAuthorizationStore, WEB_FLOW_AGE } from '../stores/web-store.js'
import {
  type AuthorizationRequest,
  BaseAuthorizationAdapter,
  type CheckDecision,
  type ResponseParts,
} from './base-authorization-adapter.js'

const localOrigin = 'https://website.invalid'
export const sessionCookieName = '__Host-9z_session'
export const flowCookieName = (challenge: string) => `__Secure-9z_flow-${challenge}`

export function readCookie(headers: Headers, name: string) {
  const prefix = `${name}=`
  const cookies = headers.get('cookie')?.split(';') ?? []
  return cookies
    .map(value => value.trim())
    .find(value => value.startsWith(prefix))
    ?.slice(prefix.length)
}

export function flowCookie(path: string, challenge: string, value: string, age = WEB_FLOW_AGE) {
  return `${flowCookieName(challenge)}=${value}; Path=${path}; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`
}

function sessionCookie(token: string, age: number) {
  return `${sessionCookieName}=${token}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`
}

type WebParams = { returnTo: string }
type WebState = { params: WebParams; identity: VerifiedIdentity | null }
type WebCommand = { kind: AuthorizationScene.Web; data: WebParams }
type WebResult = { returnTo: string; session?: { token: string; maxAge: number } }
type WebResponse = Pick<AuthorizationResponse, 'body' | 'view'>
type WebLogoutCommand = WebParams & { token: string | undefined }
type WebAuthorizationContext =
  | { identity: VerifiedIdentity; flow: null }
  | { identity: VerifiedLoginProof; flow: { id: string; proof: string } }
type WebAuthorizationServices = Pick<RedisWebAuthorizationStore, 'findSession' | 'revokeSession'> & {
  execute(command: WebCommand, context: WebAuthorizationContext): Promise<WebResult>
}

const maximumReturnToLength = 2048

function replaceRetiredViewPath(path: string) {
  return /^\/~(?:[/?#]|$)/u.test(path) ? '/' : path
}

function normalizeWebParams(input: unknown, loginPath?: string): WebParams {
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
  const route = normalizeGatewayViewPath(target.pathname)
  if (loginPath && (route === loginPath || route === authContinuePath || route === authStartPath)) {
    return { returnTo: '/' }
  }
  const canonical = target.pathname + target.search + target.hash
  if (canonical.length > maximumReturnToLength) throw new AuthorizationError(400, '跳转地址必须是站内路径。')
  return { returnTo: replaceRetiredViewPath(canonical) }
}

export class WebAuthorizationAdapter extends BaseAuthorizationAdapter<
  WebState,
  WebParams,
  AuthorizationScene.Web,
  WebCommand,
  WebAuthorizationContext,
  WebResult,
  WebResult,
  WebResponse,
  WebLogoutCommand,
  WebParams
> {
  private readonly loginPath: string

  constructor(
    private readonly services: WebAuthorizationServices,
    loginPath: string,
  ) {
    super(
      (command, context) => services.execute(command, context),
      async ({ token, returnTo }) => {
        if (token) await services.revokeSession(token)
        return { returnTo }
      },
    )
    this.loginPath = normalizeGatewayViewPath(loginPath)
  }

  protected async checkState({ headers, params }: AuthorizationRequest<AuthorizationScene.Web>): Promise<WebState> {
    const webParams = normalizeWebParams(params, this.loginPath)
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

  protected applyReturn(_params: WebParams, result: WebResult): WebResult {
    return result
  }

  protected responseReturn({ returnTo, session }: WebResult): ResponseParts<WebResponse> {
    return {
      body: { ok: true, redirectTo: authContinueLocation(returnTo) },
      view: { href: returnTo },
      ...(session && { headers: { 'set-cookie': [sessionCookie(session.token, session.maxAge)] } }),
    }
  }

  protected logoutInput({ headers, params }: AuthorizationRequest<AuthorizationScene.Web>): WebLogoutCommand {
    return { ...normalizeWebParams(params), token: readCookie(headers, sessionCookieName) }
  }

  protected logoutReturn({ returnTo }: WebParams): ResponseParts<WebResponse> {
    return {
      headers: { 'set-cookie': [sessionCookie('', 0)] },
      body: { ok: true, redirectTo: returnTo },
    }
  }
}

export function createWebAuthorizationAdapter(store: RedisWebAuthorizationStore, loginPath: string) {
  return new WebAuthorizationAdapter(
    {
      findSession: token => store.findSession(token),
      revokeSession: token => store.revokeSession(token),
      async execute({ data }, { identity, flow }) {
        if (!flow) return { returnTo: data.returnTo }
        const session = await store.finish(flow.id, flow.proof, identity)
        if (!session) throw expiredLogin()
        const { returnTo, token, maxAge } = session
        return { returnTo: replaceRetiredViewPath(returnTo), session: { token, maxAge } }
      },
    },
    loginPath,
  )
}
