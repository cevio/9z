import type {} from '@ainess/micro'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import { RpcError } from '@ainess/rpc'
import { decodeHomResponse, namespaceSchema } from '@9z/gateway-shared'
import { z } from 'zod'

const gatewayIngressModel = defineModel('gatewayIngress', {
  forward: defineModelOperation({
    inject: ['micro'],
    schema: z.strictObject({
      namespace: namespaceSchema,
      operation: z.string(),
      payload: z.instanceof(Uint8Array<ArrayBuffer>),
    }),
    async execute({ namespace, operation, payload }, { signal }, { micro }) {
      const result = await micro.request(namespace, operation, payload, { signal })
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
