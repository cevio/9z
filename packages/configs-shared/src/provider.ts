import { encodeJson, decodeJson } from '@9z/gateway-shared/protocol'
import type { MicroClient } from '@ainess/micro'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode, RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import {
  configId,
  configsService,
  defaults,
  referenceSchema,
  type ConfigDefinition,
  type ConfigValues,
  type ConfigData,
} from './definition.js'
import { backoff, subscribeConfigs, transient } from './subscription.js'

export const describeMethod = 'configs.describe'
export const publishMethod = 'configs.publish'
export async function publishConfigs(
  micro: Pick<MicroClient, 'request'>,
  definition: ConfigDefinition,
  options: { signal: AbortSignal },
) {
  await micro.request(configsService, publishMethod, encodeJson(definition), options)
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly businessConfigs: {
      definitions: readonly ConfigDefinition[]
      read<D extends ConfigDefinition>(definition: D): ConfigValues<D>
      apply(def: ConfigDefinition, next: ConfigData): void
    }
  }
}

export function configProvider(definitions: readonly ConfigDefinition[]) {
  return {
    name: 'business-configs',
    apply(ctx: Context) {
      const snapshots = new Map(definitions.map(def => [configId(def), defaults(def)]))
      if (snapshots.size !== definitions.length) throw new Error('Duplicate config key')
      ctx.provide('businessConfigs', {
        definitions,
        read<D extends ConfigDefinition>(def: D) {
          const record = snapshots.get(configId(def))
          if (!record) throw new Error('Unregistered config')
          return record as ConfigValues<D>
        },
        apply(def, next) {
          snapshots.set(configId(def), { ...snapshots.get(configId(def)), ...next })
        },
      })
    },
  }
}

export const describeConfigs: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  handle({ data }) {
    const ref = referenceSchema.parse(decodeJson(data))
    const def = ctx.businessConfigs.definitions.find(d => configId(d) === configId(ref))
    if (!def) throw new RpcError('NOT_FOUND', 'Unknown config')
    return encodeJson(def)
  },
})

export const publishBusinessConfigs = {
  name: 'publish-business-configs',
  inject: ['businessConfigs', 'micro'],
  apply(ctx: Context) {
    const { businessConfigs, micro } = ctx
    ctx.effect(() => {
      const lifetime = new AbortController()
      const signal = lifetime.signal
      async function start(def: ConfigDefinition) {
        for (let n = 0; !signal.aborted; n++) {
          try {
            await publishConfigs(micro, def, { signal })
            break
          } catch (error) {
            if (!transient(error)) throw error
            await backoff(n, signal)
          }
        }
        await subscribeConfigs(micro, def, {
          signal,
          onChange: next => businessConfigs.apply(def, next),
          onError: error => ctx.logger.warn(error),
        })
      }
      const workers = businessConfigs.definitions.map(def =>
        start(def).catch(error => {
          if (!signal.aborted) ctx.logger.error(error)
        }),
      )
      return async () => {
        lifetime.abort()
        await Promise.all(workers)
      }
    })
  },
}
