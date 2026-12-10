import { authCenter } from '@9z/auth-center-shared'
import { definePublicHOMController, encodeViewResolution } from '@9z/gateway-shared'
import { RpcMode } from '@ainess/rpc'
import type {} from '../http/authorization-start.js'
import { AuthorizationError } from '../protocol/authorization-error.js'

export default definePublicHOMController(
  ctx => ({
    mode: RpcMode.Unary,
    async handle({ data: request, signal }) {
      signal.throwIfAborted()
      if (request.namespace !== authCenter || request.path !== 'start') return encodeViewResolution({ status: 404 })
      const scene = request.rawQuery.scene
      const start = scene?.length === 1 ? ctx.authorizationStarts.get(scene[0]) : undefined
      if (!start) return encodeViewResolution({ status: 400 })

      try {
        return encodeViewResolution(await start(ctx, request, signal))
      } catch (error) {
        if (error instanceof AuthorizationError && error.status === 400) return encodeViewResolution({ status: 400 })
        throw error
      }
    },
  }),
  'view',
)
