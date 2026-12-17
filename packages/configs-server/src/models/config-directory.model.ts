import { isDeepStrictEqual } from 'node:util'
import {
  configId,
  defaults,
  definitionSchema,
  referenceSchema,
  validateValues,
  writeSchema,
  type ConfigData,
  type ConfigRecord,
} from '@9z/configs-shared'
import { defineModel, defineModelOperation, type InferModel, type ModelCall } from '@ainess/model'
import { RpcError } from '@ainess/rpc'
import type {} from '@ainess/typeorm'
import type { EntityManager } from 'typeorm'
import { z } from 'zod'
import { configs, changes } from '../entities/config.js'

export type Actor = { userId: string; isSuperAdmin: boolean }
function authorize(actor: Actor) {
  if (!actor?.isSuperAdmin) throw new RpcError('INVALID_ARGUMENT', 'Super administrator required')
}
async function notify(manager: EntityManager, ref: { namespace: string; key: string; revision: number }) {
  await manager.query('SELECT pg_notify($1,$2)', ['business_configs', `${configId(ref)}:${ref.revision}`])
}
function storageError(error: unknown): never {
  const code = error instanceof Error && 'code' in error ? error.code : undefined
  if (typeof code === 'string' && /^(?:08...|57P0[123]|53300|ECONNRESET|ECONNREFUSED|EPIPE|ETIMEDOUT)$/u.test(code))
    throw new RpcError('UNAVAILABLE', 'Configuration storage disconnected', { cause: error })
  throw error
}

const model = defineModel('configDirectory', {
  register: defineModelOperation({
    schema: definitionSchema,
    inject: ['typeorm'],
    execute(definition, { signal }, { typeorm }) {
      const { namespace, key, definitionRevision } = definition
      const ref = { namespace, key }
      return typeorm
        .transaction(async db => {
          signal?.throwIfAborted()
          const repo = db.getRepository(configs)
          const initial = defaults(definition)
          const inserted = await repo
            .createQueryBuilder()
            .insert()
            .values({ ...ref, definition, revision: 0, values: initial })
            .orIgnore()
            .returning('namespace')
            .execute()
          if (inserted.raw.length) {
            await notify(db, { ...ref, revision: 0 })
            return true
          }
          const current = await repo.findOneOrFail({ where: ref, lock: { mode: 'pessimistic_write' } })
          if (definitionRevision === current.definition.definitionRevision)
            return isDeepStrictEqual(current.definition, definition)
          if (definitionRevision < current.definition.definitionRevision) return false
          const values = { ...initial, ...current.values }
          try {
            validateValues(definition, values)
          } catch {
            return false
          }
          signal?.throwIfAborted()
          current.definition = definition
          if (!isDeepStrictEqual(current.values, values)) {
            current.values = values
            current.revision++
          }
          await repo.save(current)
          await notify(db, current)
          return true
        })
        .catch(storageError)
    },
  }),
  list: defineModelOperation({
    schema: z.null(),
    inject: ['typeorm'],
    async execute(_input, { caller, signal }: ModelCall<Actor>, { typeorm }): Promise<ConfigRecord[]> {
      authorize(caller)
      signal?.throwIfAborted()
      const rows = await typeorm.getRepository(configs).find({ order: { namespace: 'ASC', key: 'ASC' } })
      return rows.map(({ definition, revision, values }) => ({ definition, revision, values }))
    },
  }),
  save: defineModelOperation({
    schema: writeSchema,
    inject: ['typeorm'],
    async execute(
      input,
      { caller, signal }: ModelCall<Actor>,
      { typeorm },
    ): Promise<{ revision: number } | { error: 'conflict' | 'invalid' | 'missing' }> {
      authorize(caller)
      const { namespace, key, revision, definitionRevision } = input
      const ref = { namespace, key }
      return typeorm.transaction(async db => {
        const repo = db.getRepository(configs)
        const row = await repo.findOne({ where: ref, lock: { mode: 'pessimistic_write' } })
        if (!row) return { error: 'missing' } as const
        if (row.definition.definitionRevision !== definitionRevision || row.revision !== revision)
          return { error: 'conflict' } as const
        let values: ConfigData
        try {
          values = validateValues(row.definition, input.values)
        } catch {
          return { error: 'invalid' } as const
        }
        if (isDeepStrictEqual(values, row.values)) return { revision }
        signal?.throwIfAborted()
        row.values = values
        row.revision++
        await repo.save(row)
        await db.getRepository(changes).save({ ...ref, revision: row.revision, values, actor: caller.userId })
        await notify(db, row)
        signal?.throwIfAborted()
        return { revision: row.revision }
      })
    },
  }),
  snapshot: defineModelOperation({
    schema: referenceSchema.extend({ fields: z.array(z.string()).min(1) }),
    inject: ['typeorm'],
    async execute({ namespace, key, fields }, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      const record = await typeorm.getRepository(configs).findOneBy({ namespace, key }).catch(storageError)
      if (!record) return null
      if (fields.some(f => !record.definition.shared.includes(f)))
        throw new RpcError('INVALID_ARGUMENT', 'Field is not shared')
      return {
        type: 'snapshot' as const,
        epoch: String(record.definition.definitionRevision),
        revision: record.revision,
        configs: [{ namespace, values: fields.map(f => ({ path: [key, f], value: record.values[f] })) }],
      }
    },
  }),
})
declare module '@ainess/model' {
  interface ModelTypes {
    configDirectory: InferModel<typeof model>
  }
}
export default model
