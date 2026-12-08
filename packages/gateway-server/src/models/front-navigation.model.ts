import { frontNavigationSchema } from '@9z/gateway-shared'
import '@ainess/ioredis'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import { waitForSignal } from '@ainess/runtime/abort'
import { z } from 'zod'

const navigationKey = '9z:gateway:front-navigation'

const publishIfCurrent = `
  local previous = redis.call('HGET', KEYS[1], ARGV[1])
  if previous then
    -- Read the only revision field without decoding the snapshot's entry strings.
    local stored = tonumber(previous:match('"revision":(%d+)[,}]'))
    local revision = tonumber(ARGV[2])
    if revision < stored then return 0 end
    if revision == stored then return previous == ARGV[3] and 1 or 0 end
  end
  redis.call('HSET', KEYS[1], ARGV[1], ARGV[3])
  return 1
`

// EVAL is routed to the primary even when the Cluster client allows replica reads.
const readNavigation = "return redis.call('HVALS', KEYS[1])"

const model = defineModel('frontNavigation', {
  publish: defineModelOperation({
    schema: frontNavigationSchema,
    inject: ['ioredis'],
    async execute(snapshot, { signal }, { ioredis }) {
      signal?.throwIfAborted()
      const update = ioredis.eval(
        publishIfCurrent,
        1,
        navigationKey,
        snapshot.namespace,
        snapshot.revision,
        JSON.stringify(snapshot),
      )
      return Number(await waitForSignal(update, signal)) === 1
    },
  }),
  list: defineModelOperation({
    schema: z.null(),
    inject: ['ioredis'],
    async execute(_input, { signal }, { ioredis }) {
      signal?.throwIfAborted()
      const records = (await waitForSignal(ioredis.eval(readNavigation, 1, navigationKey), signal)) as string[]
      return records
        .map(record => frontNavigationSchema.parse(JSON.parse(record)))
        .sort((a, b) => a.namespace.localeCompare(b.namespace))
    },
  }),
})

declare module '@ainess/model' {
  interface ModelTypes {
    frontNavigation: InferModel<typeof model>
  }
}

export default model
