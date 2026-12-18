import { readConfigOptions, readConfigValue, subscribeConfig } from '@ainess/config-center-client'
import { defineService, type InferService } from '@ainess/framework'
import { passkeySettings, verificationSettings } from './account-config.js'
import { userCenter } from '@9z/user-center-shared'

const verification = { namespace: userCenter, paths: [['verification']] }
const passkeyPath = ['passkey']

const settings = defineService(
  'userCenterSettings',
  subscribeConfig({
    subscriptions: [{ namespace: userCenter, paths: [...verification.paths, passkeyPath] }],
    parse: snapshot => ({
      verificationSecret: verificationSettings.parse(readConfigOptions(snapshot, verification)).secret,
      passkey: passkeySettings.parse(readConfigValue(snapshot, userCenter, passkeyPath)),
    }),
    setup: (_ctx, { config }) => config.initial,
  }),
)

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly userCenterSettings: InferService<typeof settings>
  }
}

export default settings
