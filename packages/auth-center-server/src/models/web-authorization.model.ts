import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import { flowCookieName } from '../adapters/web-authorization-adapter.js'
import { expiredLogin } from '../protocol/authorization-error.js'
import { type WebAuthorizationInput, webAuthorizationInputs, webAuthorizationRequest } from '@9z/auth-center-shared'
import type {} from '../services/auth-center.service.js'

function requestHeaders(cookie: string) {
  return new Headers({ cookie })
}

function webRequest({ cookie, ...request }: WebAuthorizationInput<'check'>) {
  return { ...request, headers: requestHeaders(cookie) }
}

const model = defineModel('webAuthorization', {
  logout: defineModelOperation({
    schema: webAuthorizationRequest,
    inject: ['authCenter'],
    execute(input, { signal }, { authCenter }) {
      signal?.throwIfAborted()
      return authCenter.logout(webRequest(input))
    },
  }),
  check: defineModelOperation({
    schema: webAuthorizationInputs.check,
    inject: ['authCenter'],
    async execute(input, _call, { authCenter }) {
      const checked = await authCenter.beginWeb(webRequest(input))
      if (checked.kind === 'ready') return { kind: checked.kind, response: checked.response }

      const { challenge, binding } = checked.flow
      return {
        kind: checked.kind,
        response: checked.response,
        flow: { challenge, cookie: `${flowCookieName(challenge)}=${binding}` },
      }
    },
  }),
  start: defineModelOperation({
    schema: webAuthorizationInputs.check,
    inject: ['authCenter'],
    execute(input, _call, { authCenter }) {
      return authCenter.beginWeb(webRequest(input))
    },
  }),
  resolveContinuation: defineModelOperation({
    schema: webAuthorizationInputs.check,
    inject: ['authCenter'],
    execute(input, _call, { authCenter }) {
      return authCenter.resolveWebContinuation(webRequest(input))
    },
  }),
  inspect: defineModelOperation({
    schema: webAuthorizationInputs.inspect,
    inject: ['authCenter'],
    async execute({ challenge, cookie, requireVerified }, _call, { authCenter }) {
      const flow = await authCenter.readWebLogin(challenge, requestHeaders(cookie))
      if (requireVerified && !flow.identity) throw expiredLogin()
      return { userId: flow.identity?.userId ?? null }
    },
  }),
  hold: defineModelOperation({
    schema: webAuthorizationInputs.hold,
    inject: ['authCenter'],
    async execute({ flow: { challenge, cookie }, identity }, _call, { authCenter }) {
      const flow = await authCenter.readWebLogin(challenge, requestHeaders(cookie))
      await authCenter.holdWebLogin(flow, identity)
      return null
    },
  }),
  apply: defineModelOperation({
    schema: webAuthorizationInputs.apply,
    inject: ['authCenter'],
    async execute({ flow: { challenge, cookie }, identity }, _call, { authCenter }) {
      const headers = requestHeaders(cookie)
      if (!identity) return authCenter.completeVerifiedWebLogin(challenge, headers)
      const flow = await authCenter.readWebLogin(challenge, headers)
      return authCenter.completeWebLogin(flow, identity)
    },
  }),
  identity: defineModelOperation({
    schema: webAuthorizationInputs.identity,
    inject: ['authCenter'],
    execute({ cookie }, _call, { authCenter }) {
      return authCenter.findWebIdentity(requestHeaders(cookie))
    },
  }),
  readEpoch: defineModelOperation({
    schema: webAuthorizationInputs.readEpoch,
    inject: ['authCenter'],
    execute({ userId }, _call, { authCenter }) {
      return authCenter.readEpoch(userId)
    },
  }),
  revoke: defineModelOperation({
    schema: webAuthorizationInputs.revoke,
    inject: ['authCenter'],
    async execute({ userId }, _call, { authCenter }) {
      await authCenter.revokeUser(userId)
      return null
    },
  }),
})

declare module '@ainess/model' {
  interface ModelTypes {
    webAuthorization: InferModel<typeof model>
  }
}

export default model
