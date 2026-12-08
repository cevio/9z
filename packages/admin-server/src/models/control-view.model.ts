import { adminNavigationSchema, adminNavigationService } from '@9z/admin-shared'
import {
  adminViewResolveMethod,
  decodeViewResolution,
  encodeViewRequest,
  viewRequestSchema,
  type ViewResolution,
  type ViewSlot,
} from '@9z/gateway-shared'
import '@ainess/micro'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import { RpcError } from '@ainess/rpc'
import { z } from 'zod'
import type {} from '../services/control-shell.service.js'

export const controlOverviewPath = 'overview'
export const controlOverviewTitle = '后台管理'

function verifyRedirect(namespace: string, location: string) {
  const base = 'http://control.internal'
  const servicePrefix = `/${adminNavigationService}/${namespace}/`
  const target = new URL(location, base)
  if (
    !location.startsWith('/') ||
    location.startsWith('//') ||
    location.includes('\\') ||
    target.origin !== base ||
    !target.pathname.startsWith(servicePrefix) ||
    target.pathname.length === servicePrefix.length
  ) {
    throw new RpcError('INTERNAL', 'Admin view redirect must target a page inside the delegating service')
  }
}

const model = defineModel('controlView', {
  resolve: defineModelOperation({
    schema: z.strictObject({ request: viewRequestSchema, snapshots: z.array(adminNavigationSchema) }),
    inject: ['micro', 'controlShell'],
    async execute({ request, snapshots }, { signal }, { micro, controlShell }): Promise<ViewResolution> {
      signal?.throwIfAborted()
      const shell: ViewSlot = { target: controlShell.target(), service: adminNavigationService }
      if (request.path === controlOverviewPath) {
        return { status: 200, layout: 'control', title: controlOverviewTitle, slots: [shell] }
      }

      const slash = request.path.indexOf('/')
      if (slash <= 0 || slash === request.path.length - 1) return { status: 404 }
      const namespace = request.path.slice(0, slash)
      const path = request.path.slice(slash + 1)
      const registration = snapshots.find(snapshot => snapshot.namespace === namespace)
      if (!registration?.entries.length) return { status: 404 }

      const response = await micro.request(
        namespace,
        adminViewResolveMethod,
        encodeViewRequest({ ...request, namespace, path }),
        {
          signal,
        },
      )
      let result: ViewResolution
      try {
        result = decodeViewResolution(response)
      } catch (cause) {
        throw new RpcError('INTERNAL', 'Invalid Admin View response from Micro', { cause })
      }
      if (result.status === 404) return result
      if (result.status !== 200) {
        verifyRedirect(namespace, result.location)
        return result
      }

      const slots = result.slots.map(slot => ({ ...slot, service: namespace }))
      return { status: 200, layout: 'control', title: result.title, slots: [shell, ...slots] }
    },
  }),
})

declare module '@ainess/model' {
  interface ModelTypes {
    controlView: InferModel<typeof model>
  }
}

export default model
