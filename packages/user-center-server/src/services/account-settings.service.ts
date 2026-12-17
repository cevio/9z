import { readConfigOptions, readConfigValue, subscribeConfig } from '@ainess/config-center-client'
import { defineService, type InferService } from '@ainess/framework'
import { z } from 'zod'
import { userCenter } from '@9z/user-center-shared'

const verification = { namespace: userCenter, paths: [['verification']] }
const options = z.strictObject({ secret: z.string().min(32) })

const passkeyPath = ['passkey']
export const passkeySettings = z
  .strictObject({
    rpId: z.union([z.literal('localhost'), z.string().regex(z.regexes.domain)]),
    origins: z.array(z.string()).min(1),
  })
  .refine(
    ({ rpId, origins }) =>
      origins.every(value => {
        const url = URL.parse(value)
        return (
          url?.origin === value &&
          z.regexes.hostname.test(url.hostname) &&
          (url.hostname === rpId || url.hostname.endsWith(`.${rpId}`)) &&
          (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'))
        )
      }),
    '通行密钥来源须为 RP ID 本身或其子域的 HTTPS 来源，本机可用 http://localhost。',
  )
  .optional()

const settings = defineService(
  'userCenterSettings',
  subscribeConfig({
    subscriptions: [{ namespace: userCenter, paths: [...verification.paths, passkeyPath] }],
    parse: snapshot => ({
      verificationSecret: options.parse(readConfigOptions(snapshot, verification)).secret,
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
