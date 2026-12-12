import { isAbsolute } from 'node:path'
import { readConfigOptions, readConfigValue, watchConfig, type WatchedConfig } from '@ainess/config-center-client'
import { z } from 'zod'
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

const artifactDirectoryPath = ['rsc', 'artifactDirectory']
const artifactDirectorySchema = z.string().refine(isAbsolute, 'gateway.rsc.artifactDirectory must be an absolute path')

type GatewaySettings = { upload: z.infer<typeof gatewayIngressSettingsSchema>; artifactDirectory: string }

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly gatewaySettings: WatchedConfig<GatewaySettings>
  }
}

export const gatewaySettings = watchConfig('gatewaySettings', {
  subscriptions: [uploadConfig, { namespace: 'gateway', paths: [artifactDirectoryPath] }],
  parse(snapshot): GatewaySettings {
    return {
      upload: gatewayIngressSettingsSchema.parse(readConfigOptions(snapshot, uploadConfig)),
      artifactDirectory: artifactDirectorySchema.parse(readConfigValue(snapshot, 'gateway', artifactDirectoryPath)),
    }
  },
})
