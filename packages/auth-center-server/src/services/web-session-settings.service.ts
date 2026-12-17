import { authCenter } from '@9z/auth-center-shared'
import { readConfigValue, subscribeConfig } from '@ainess/config-center-client'
import { defineService, type InferService } from '@ainess/framework'
import { z } from 'zod'

const path = ['web', 'cookieDomain']
const cookieDomain = z.string().regex(z.regexes.domain, 'Web 会话共享域名应为不含协议和端口的域名。').optional()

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
