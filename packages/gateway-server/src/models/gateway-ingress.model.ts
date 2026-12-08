import type {} from '@ainess/micro'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import { RpcError } from '@ainess/rpc'
import { decodeHomResponse, homMethod, namespaceSchema } from '@9z/gateway-shared'
import { z } from 'zod'

const gatewayIngressModel = defineModel('gatewayIngress', {
  forward: defineModelOperation({
    inject: ['micro'],
    schema: z.object({ namespace: namespaceSchema, payload: z.instanceof(Uint8Array<ArrayBuffer>) }),
    async execute({ namespace, payload }, { signal }, { micro }) {
      const result = await micro.request(namespace, homMethod, payload, { signal })
      try {
        return decodeHomResponse(result)
      } catch (error) {
        throw new RpcError('INTERNAL', 'Invalid target response', { cause: error })
      }
    },
  }),
})

declare module '@ainess/model' {
  interface ModelTypes {
    gatewayIngress: InferModel<typeof gatewayIngressModel>
  }
}

export default gatewayIngressModel
