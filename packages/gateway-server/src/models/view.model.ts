import { decodeViewResolution, namespaceSchema, viewResolveMethod } from '@9z/gateway-shared'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import '@ainess/micro'
import { RpcError } from '@ainess/rpc'
import { z } from 'zod'

const model = defineModel('publicView', {
  resolve: defineModelOperation({
    schema: z.strictObject({ namespace: namespaceSchema, payload: z.instanceof(Uint8Array<ArrayBuffer>) }),
    inject: ['micro'],
    async execute({ namespace, payload }, { signal }, { micro }) {
      const response = await micro.request(namespace, viewResolveMethod, payload, { signal })
      try {
        return decodeViewResolution(response)
      } catch (cause) {
        throw new RpcError('INTERNAL', 'Invalid View response from Micro', { cause })
      }
    },
  }),
})

declare module '@ainess/model' {
  interface ModelTypes {
    publicView: InferModel<typeof model>
  }
}

export default model
