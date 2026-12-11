import { adminNavigationSchema } from '@9z/admin-shared'
import { namespaceSchema } from '@9z/gateway-shared'
import '@ainess/ioredis'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import { waitForSignal } from '@ainess/runtime/abort'
import { z } from 'zod'

const navigationKey = '9z:catalog:admin'

const publishIfCurrent = `
local current = redis.call('HGET', KEYS[1], ARGV[1])
if current then
  -- Read the only revision field without decoding the snapshot's entry strings.
  local revision = tonumber(current:match('"revision":(%d+)[,}]'))
  local nextRevision = tonumber(ARGV[2])
  if revision > nextRevision then return -1 end
  if revision == nextRevision then
    if current == ARGV[3] then return 0 end
    return -2
  end
end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[3])
return 1
`

// EVAL reads the primary even when the Redis Cluster client allows reads from replicas.
const readNavigation = "return redis.call('HVALS', KEYS[1])"
const readScope = "return redis.call('HGET', KEYS[1], ARGV[1])"

const model = defineModel('adminNavigation', {
  publish: defineModelOperation({
    schema: adminNavigationSchema,
    inject: ['ioredis'],
    async execute(snapshot, { signal }, { ioredis }) {
      signal?.throwIfAborted()
      const update = ioredis.eval(
        publishIfCurrent,
        1,
        navigationKey,
        snapshot.namespace,
        String(snapshot.revision),
        JSON.stringify(snapshot),
      )
      const result = Number(await waitForSignal(update, signal))
      if (result === -1) return 'stale'
      if (result === -2) return 'conflict'
      return 'accepted'
    },
  }),
  list: defineModelOperation({
    schema: z.null(),
    inject: ['ioredis'],
    async execute(_input, { signal }, { ioredis }) {
      signal?.throwIfAborted()
      const records = (await waitForSignal(ioredis.eval(readNavigation, 1, navigationKey), signal)) as string[]
      return records
        .map(record => adminNavigationSchema.parse(JSON.parse(record)))
        .sort((a, b) => a.namespace.localeCompare(b.namespace, 'en'))
    },
  }),
  containsPage: defineModelOperation({
    schema: z.strictObject({ namespace: namespaceSchema, path: z.string() }),
    inject: ['ioredis'],
    async execute({ namespace, path }, { signal }, { ioredis }) {
      signal?.throwIfAborted()
      const record = (await waitForSignal(ioredis.eval(readScope, 1, navigationKey, namespace), signal)) as
        | string
        | null
      if (record === null) return false
      const { entries } = adminNavigationSchema.parse(JSON.parse(record))
      return entries.some(entry =>
        'children' in entry ? entry.children.some(link => link.path === path) : entry.path === path,
      )
    },
  }),
})

declare module '@ainess/model' {
  interface ModelTypes {
    adminNavigation: InferModel<typeof model>
  }
}

export default model
