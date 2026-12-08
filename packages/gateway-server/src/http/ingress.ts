import { rpcPayloadLimit } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { homMethod } from '@9z/gateway-shared'
import { z } from 'zod'
import type {} from '../settings.js'
import { createUploadStore, uploadSettingsSchema } from './upload-store.js'

export const gatewayIngressSettingsSchema = uploadSettingsSchema.extend({
  maxJsonBytes: z.number().int().min(1).default(rpcPayloadLimit(homMethod)),
})

export type GatewayIngressSettings = z.input<typeof gatewayIngressSettingsSchema>

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly gatewayIngress: {
      readonly maxJsonBytes: number
      readonly stage: Awaited<ReturnType<typeof createUploadStore>>['stage']
    }
  }
}

export function createGatewayIngress(options?: GatewayIngressSettings) {
  const settings = options === undefined ? undefined : gatewayIngressSettingsSchema.parse(options)
  return {
    name: 'gateway-ingress',
    inject: settings === undefined ? ['gatewaySettings'] : [],
    async apply(ctx: Context) {
      const { maxJsonBytes, ...uploadSettings } = settings ?? ctx.gatewaySettings.initial.upload
      await ctx.effect(async () => {
        const uploads = await createUploadStore(uploadSettings, error => ctx.logger.error(error))
        ctx.provide('gatewayIngress', { maxJsonBytes, stage: uploads.stage })
        return () => uploads.close()
      })
    },
  }
}
