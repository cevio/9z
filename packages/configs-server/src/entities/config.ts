import { EntitySchema } from 'typeorm'
import type { ConfigRecord, ConfigData } from '@9z/configs-shared'

const identity = { namespace: { type: 'text', primary: true }, key: { type: 'text', primary: true } } as const
const revision = { type: 'bigint', transformer: { to: String, from: Number } } as const
export const configs = new EntitySchema<ConfigRecord & { namespace: string; key: string }>({
  name: 'BusinessConfig',
  tableName: 'business_configs',
  columns: { ...identity, revision, definition: { type: 'simple-json' }, values: { type: 'simple-json' } },
})
export const changes = new EntitySchema<{
  namespace: string
  key: string
  revision: number
  actor: string
  values: ConfigData
  createdAt: Date
}>({
  name: 'ConfigChange',
  tableName: 'config_changes',
  columns: {
    ...identity,
    revision: { ...revision, primary: true },
    actor: { type: 'text' },
    values: { type: 'simple-json' },
    createdAt: { type: 'timestamptz', createDate: true, name: 'created_at' },
  },
})
