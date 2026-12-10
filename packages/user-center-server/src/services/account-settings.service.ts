import { readConfigOptions, subscribeConfig } from '@ainess/config-center-client'
import { defineService, type InferService } from '@ainess/framework'
import { z } from 'zod'
import { userCenter } from '../protocol/namespace.js'

const verification = { namespace: userCenter, paths: [['verification']] }
const options = z.strictObject({ secret: z.string().min(32) })

const settings = defineService('userCenterSettings', {
  ...subscribeConfig({
    subscriptions: [verification],
    parse: snapshot => options.parse(readConfigOptions(snapshot, verification)),
    setup: (_ctx, { config }) => ({ verificationSecret: config.initial.secret }),
  }),
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly userCenterSettings: InferService<typeof settings>
  }
}

export default settings
