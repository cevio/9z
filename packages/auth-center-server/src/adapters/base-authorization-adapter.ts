import type { AuthorizationContinueView } from '../protocol/authorization-protocol.js'
import type { AuthorizationScene } from '../protocol/authorization-scene.js'

export type VerifiedIdentity = { userId: string; authTime: number; sessionId?: string }
export type VerifiedLoginProof = Omit<VerifiedIdentity, 'sessionId'> & { credentialEpoch?: string | null }

export type AuthorizationRequest<S extends AuthorizationScene = AuthorizationScene> = {
  scene: S
  headers: Headers
  params?: unknown
}

export type CheckDecision<P> =
  | { kind: 'login_required'; params: P }
  | { kind: 'ready'; params: P; identity: VerifiedIdentity }

export type AuthorizationFlow = { id: string; proof: string }

export type ResponseParts = {
  status?: number
  headers?: Record<string, string[]>
  body: Record<string, string | number | boolean>
  view?: AuthorizationContinueView
}

export type AuthorizationResponse = Required<Omit<ResponseParts, 'view'>> & Pick<ResponseParts, 'view'>

export type AuthorizationCommands = {
  [AuthorizationScene.Web]: {
    input: { returnTo: string }
    output: { returnTo: string; session?: { token: string; maxAge: number } }
  }
}

export type CommandKind = keyof AuthorizationCommands
export type Command<K extends CommandKind> = { kind: K; data: AuthorizationCommands[K]['input'] }
export type ExecutionResult<K extends CommandKind> = AuthorizationCommands[K]['output']

export type AuthorizationContext =
  | { identity: VerifiedIdentity; flow: null }
  | { identity: VerifiedLoginProof; flow: AuthorizationFlow }

export type AuthorizationServices<K extends CommandKind = CommandKind> = {
  findSession(token: string): Promise<VerifiedIdentity | null>
  revokeSession(token: string): Promise<void>
  execute(command: Command<K>, context: AuthorizationContext): Promise<ExecutionResult<K>>
}

export type AppliedAuthorization<R> = { data: R }

export abstract class BaseAuthorizationAdapter<State, P, K extends CommandKind, R> {
  constructor(protected readonly services: AuthorizationServices<K>) {}

  async check(request: AuthorizationRequest<K>): Promise<CheckDecision<P>> {
    const state = await this.checkState(request)
    return this.checkReturn(state)
  }

  async applyAuthorization(params: P, context: AuthorizationContext): Promise<AppliedAuthorization<R>> {
    const command = this.applyInput(params)
    const result = await this.services.execute(command, context)
    return { data: this.applyReturn(params, result) }
  }

  buildResponse({ data }: AppliedAuthorization<R>): AuthorizationResponse {
    const { status = 200, body, headers, view } = this.responseReturn(data)
    return { status, body, headers: { 'cache-control': ['no-store'], ...headers }, ...(view && { view }) }
  }

  protected abstract checkState(request: AuthorizationRequest<K>): Promise<State>
  protected abstract checkReturn(state: State): CheckDecision<P>
  protected abstract applyInput(params: P): Command<K>
  protected abstract applyReturn(params: P, result: ExecutionResult<K>): R
  protected abstract responseReturn(data: R): ResponseParts
}
