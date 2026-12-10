import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcError, RpcMode } from '@ainess/rpc'
import type {} from '../../models/web-authorization.model.js'
import { AuthorizationError } from '../../protocol/authorization-error.js'
import {
  decodeAuthorizationCommand,
  encodeAuthorizationFailure,
  encodeAuthorizationResult,
} from '../../protocol/authorization-protocol.js'

const web: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    let command: ReturnType<typeof decodeAuthorizationCommand>
    try {
      command = decodeAuthorizationCommand(data)
    } catch (cause) {
      throw new RpcError('INVALID_ARGUMENT', 'Invalid Web authorization command', { cause })
    }

    signal.throwIfAborted()
    const auth = ctx.models.webAuthorization
    const call = { caller: null, signal }
    const { action, input } = command
    try {
      switch (action) {
        case 'check':
          return encodeAuthorizationResult(action, await auth.check(input, call))
        case 'inspect':
          return encodeAuthorizationResult(action, await auth.inspect(input, call))
        case 'hold':
          return encodeAuthorizationResult(action, await auth.hold(input, call))
        case 'apply':
          return encodeAuthorizationResult(action, await auth.apply(input, call))
        case 'identity':
          return encodeAuthorizationResult(action, await auth.identity(input, call))
        case 'readEpoch':
          return encodeAuthorizationResult(action, await auth.readEpoch(input, call))
        case 'revoke':
          return encodeAuthorizationResult(action, await auth.revoke(input, call))
      }
    } catch (error) {
      if (!(error instanceof AuthorizationError)) throw error
      return encodeAuthorizationFailure({ status: error.status, message: error.message, code: error.code })
    }
  },
})

export default web
