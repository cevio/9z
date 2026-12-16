import { setTimeout as wait } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import {
  configWatchMethod,
  decodeConfigMessages,
  encodeConfigWatchRequest,
  type ConfigSnapshot,
} from '@ainess/config-center-shared'
import type { MicroClient } from '@ainess/micro'
import { RpcError } from '@ainess/rpc'
import { configsService, fieldError, type ConfigDefinition, type ConfigValues } from './definition.js'

export function transient(error: unknown) {
  return error instanceof RpcError && ['UNAVAILABLE', 'DEADLINE_EXCEEDED', 'CANCELLED'].includes(error.code)
}
export async function backoff(attempt: number, signal: AbortSignal) {
  try {
    await wait(Math.min(100 * 2 ** attempt, 5000), undefined, { signal })
  } catch (error) {
    if (!signal.aborted) throw error
  }
}
function project(def: ConfigDefinition, fields: readonly string[], message: ConfigSnapshot) {
  const [doc] = message.configs
  if (message.configs.length !== 1 || doc.namespace !== def.namespace || doc.values.length !== fields.length)
    throw new TypeError('Unexpected config snapshot')
  const values = new Map<string, unknown>()
  for (const { path, value } of doc.values) {
    const [key, name] = path
    if (
      path.length !== 2 ||
      key !== def.key ||
      !fields.includes(name) ||
      values.has(name) ||
      fieldError(def.fields[name], value)
    )
      throw new TypeError('Unexpected config field or value')
    values.set(name, value)
  }
  return Object.fromEntries(values)
}

type Names<D extends ConfigDefinition> = keyof D['fields'] & D['shared'][number]
export async function subscribeConfigs<D extends ConfigDefinition, K extends Names<D> = Names<D>>(
  micro: Pick<MicroClient, 'stream'>,
  def: D,
  options: {
    fields?: readonly K[]
    signal: AbortSignal
    onChange: (values: Pick<ConfigValues<D>, K>, revision: number) => void | Promise<void>
    onError?: (error: unknown) => void
  },
) {
  const { signal, onChange, onError } = options
  const fields = [...(options.fields ?? def.shared)]
  if (!fields.length || new Set(fields).size !== fields.length || fields.some(k => !def.shared.includes(k)))
    throw new TypeError('Invalid subscription fields')
  const request = encodeConfigWatchRequest({
    subscriptions: [{ namespace: def.namespace, paths: fields.map(k => [def.key, k]) }],
  })
  let applied: Record<string, unknown> | undefined
  let revision = -1,
    attempt = 0
  while (!signal.aborted) {
    try {
      const stream = micro.stream(configsService, configWatchMethod, request, {
        signal,
        timeoutMs: false,
        firstResponseTimeoutMs: 5000,
        readIdleTimeoutMs: 30000,
      })
      for await (const message of decodeConfigMessages(stream)) {
        if (signal.aborted) return
        if (message.type === 'heartbeat') continue
        if (message.type !== 'snapshot') throw new TypeError('Expected a complete config snapshot')
        const next = project(def, fields, message)
        if (message.revision <= revision) continue
        if (!isDeepStrictEqual(applied, next)) {
          try {
            await onChange(structuredClone(next) as Pick<ConfigValues<D>, K>, message.revision)
          } catch (error) {
            if (signal.aborted) return
            // The last successful revision remains eligible for replay on the next stream.
            onError?.(error)
            break
          }
          applied = next
        }
        revision = message.revision
        attempt = 0
      }
    } catch (error) {
      if (signal.aborted) return
      if (!transient(error)) throw error
    }
    await backoff(attempt++, signal)
  }
}
