import { readConfigOptions, watchConfig, type WatchedConfig } from '@ainess/config-center-client'
import type { z } from 'zod'
import { gatewayIngressSettingsSchema } from './http/ingress.js'

const uploadConfig = {
  namespace: 'gateway',
  paths: [
    ['http', 'uploadDirectory'],
    ['http', 'maxJsonBytes'],
    ['http', 'maxUploadBytes'],
    ['http', 'maxUploadFileBytes'],
    ['http', 'maxUploadFiles'],
    ['http', 'maxUploadFields'],
    ['http', 'maxUploadFieldBytes'],
    ['http', 'uploadReceiveTimeoutMs'],
    ['http', 'uploadTtlMs'],
  ],
}

type GatewaySettings = { upload: z.infer<typeof gatewayIngressSettingsSchema> }

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly gatewaySettings: WatchedConfig<GatewaySettings>
  }
}

export const gatewaySettings = watchConfig('gatewaySettings', {
  subscriptions: [uploadConfig],
  parse(snapshot): GatewaySettings {
    return {
      upload: gatewayIngressSettingsSchema.parse(readConfigOptions(snapshot, uploadConfig)),
    }
  },
})
