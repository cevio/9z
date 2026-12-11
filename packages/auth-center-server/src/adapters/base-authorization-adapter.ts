import type { VerifiedIdentity } from '@9z/auth-center-shared'

export type AuthorizationRequest<S extends string> = {
  scene: S
  headers: Headers
  params?: unknown
}

export type CheckDecision<P> =
  | { kind: 'login_required'; params: P }
  | { kind: 'ready'; params: P; identity: VerifiedIdentity }

type ResponseEnvelope = { status: number; headers: Record<string, string[]> }
export type ResponseParts<Payload extends object> = Partial<ResponseEnvelope> & Payload

export type AppliedAuthorization<R> = { data: R }

export abstract class BaseAuthorizationAdapter<
  State,
  P,
  Scene extends string,
  Command,
  Context,
  Result,
  R,
  Payload extends object,
  LogoutCommand,
  LogoutResult,
> {
  constructor(
    private readonly execute: (command: Command, context: Context) => Promise<Result>,
    private readonly executeLogout: (command: LogoutCommand) => Promise<LogoutResult>,
  ) {}

  async check(request: AuthorizationRequest<Scene>): Promise<CheckDecision<P>> {
    const state = await this.checkState(request)
    return this.checkReturn(state)
  }

  async applyAuthorization(params: P, context: Context): Promise<AppliedAuthorization<R>> {
    const command = this.applyInput(params)
    const result = await this.execute(command, context)
    return { data: this.applyReturn(params, result) }
  }

  buildResponse({ data }: AppliedAuthorization<R>): ResponseEnvelope & Payload {
    return this.normalizeResponse(this.responseReturn(data))
  }

  async logout(request: AuthorizationRequest<Scene>): Promise<ResponseEnvelope & Payload> {
    const command = this.logoutInput(request)
    const result = await this.executeLogout(command)
    return this.normalizeResponse(this.logoutReturn(result))
  }

  private normalizeResponse(response: ResponseParts<Payload>): ResponseEnvelope & Payload {
    return {
      ...response,
      status: response.status ?? 200,
      headers: { 'cache-control': ['no-store'], ...response.headers },
    }
  }

  protected abstract checkState(request: AuthorizationRequest<Scene>): Promise<State>
  protected abstract checkReturn(state: State): CheckDecision<P>
  protected abstract applyInput(params: P): Command
  protected abstract applyReturn(params: P, result: Result): R
  protected abstract responseReturn(data: R): ResponseParts<Payload>
  protected abstract logoutInput(request: AuthorizationRequest<Scene>): LogoutCommand
  protected abstract logoutReturn(result: LogoutResult): ResponseParts<Payload>
}
