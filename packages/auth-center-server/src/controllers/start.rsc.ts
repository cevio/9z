import { authCenter } from '@9z/auth-center-shared'
import { definePageController } from '@9z/gateway-shared'
import type {} from '../http/authorization-start.js'
import { AuthorizationError } from '../protocol/authorization-error.js'

export default definePageController(ctx => async ({ data: request, signal }) => {
  if (request.namespace !== authCenter || request.path !== 'start') return { status: 404 }
  const scene = request.rawQuery.scene
  const start = scene?.length === 1 ? ctx.authorizationStarts.get(scene[0]) : undefined
  if (!start) return { status: 400 }

  try {
    return await start(ctx, request, signal)
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 400) return { status: 400 }
    throw error
  }
})
