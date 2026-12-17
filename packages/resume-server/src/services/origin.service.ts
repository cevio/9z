import { readConfigValue, subscribeConfig } from '@ainess/config-center-client'
import { defineService, type InferService } from '@ainess/framework'
import { z } from 'zod'
import { resume } from '../protocol/routes.js'
const origin = z.url({ protocol: /^https?$/u }).refine(value => new URL(value).origin === value)
const settings = defineService(
  'resumeOrigin',
  subscribeConfig({
    subscriptions: [{ namespace: resume, paths: [['origin']] }],
    parse: snapshot => origin.parse(readConfigValue(snapshot, resume, ['origin'])),
    setup: (_ctx, { config }) => ({ origin: config.initial }),
  }),
)
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly resumeOrigin: InferService<typeof settings>
  }
}
export default settings
