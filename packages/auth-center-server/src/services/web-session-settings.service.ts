import { authCenter } from '@9z/auth-center-shared'
import { readConfigValue, subscribeConfig } from '@ainess/config-center-client'
import { defineService, type InferService } from '@ainess/framework'
import { cookieDomain } from './web-session-config.js'

const path = ['web', 'cookieDomain']

const settings = defineService(
  'webSessionSettings',
  subscribeConfig({
    subscriptions: [{ namespace: authCenter, paths: [path] }],
    parse: snapshot => ({ cookieDomain: cookieDomain.parse(readConfigValue(snapshot, authCenter, path)) }),
    setup: (_ctx, { config }) => config.initial,
  }),
)

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly webSessionSettings: InferService<typeof settings>
  }
}

export default settings
