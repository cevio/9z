import { readConfigValue, watchConfig, type WatchedConfig } from '@ainess/config-center-client'
import { z } from 'zod'
export const loopback = (hostname: string) => ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
export const secureUrl = z.url().refine(value => {
  const url = new URL(value)
  return (
    !url.username &&
    !url.password &&
    !value.includes('#') &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && loopback(url.hostname)))
  )
})
export const mcpOrigin = secureUrl.refine(value => new URL(value).origin === value).optional()
const path = ['mcp', 'origin']
export const mcpSettings = (namespace: string) =>
  watchConfig('mcpSettings', {
    subscriptions: [{ namespace, paths: [path] }],
    parse(snapshot) {
      return { origin: mcpOrigin.parse(readConfigValue(snapshot, namespace, path)) }
    },
  })
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly mcpSettings: WatchedConfig<{ origin?: string }>
  }
}
