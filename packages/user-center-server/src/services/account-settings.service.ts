import { isIP } from 'node:net'
import { readConfigOptions, readConfigValue, subscribeConfig } from '@ainess/config-center-client'
import { defineService, type InferService } from '@ainess/framework'
import { z } from 'zod'
import { userCenter } from '@9z/user-center-shared'

const verification = { namespace: userCenter, paths: [['verification']] }
const options = z.strictObject({ secret: z.string().min(32) })

const passkeyPath = ['passkey', 'origin']
const origin = z
  .url()
  .refine(value => {
    const url = new URL(value)
    return (
      url.origin === value &&
      !isIP(url.hostname.replace(/^\[|\]$/gu, '')) &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'))
    )
  }, '通行密钥需要 HTTPS 来源或本机的 http://localhost 来源。')
  .optional()

const settings = defineService(
  'userCenterSettings',
  subscribeConfig({
    subscriptions: [{ namespace: userCenter, paths: [...verification.paths, passkeyPath] }],
    parse: snapshot => ({
      verificationSecret: options.parse(readConfigOptions(snapshot, verification)).secret,
      passkeyOrigin: origin.parse(readConfigValue(snapshot, userCenter, passkeyPath)),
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
