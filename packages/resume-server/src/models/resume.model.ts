import { defineModel, defineModelOperation, type InferModel, type ModelCall } from '@ainess/model'
import type {} from '@ainess/typeorm'
import type { z } from 'zod'
import {
  byId,
  byCode,
  deleteInput,
  empty,
  listInput,
  resumeShareCommandSchema,
  saveInput,
} from '../protocol/contracts.js'
import { ResumeError } from './errors.js'
import { ResumeStore } from './resume-store.js'
export type Identity = { userId: string; isSuperAdmin?: boolean; expectedResumeId?: string | null } | null

function owner<S extends z.ZodType, R>(
  schema: S,
  run: (store: ResumeStore, id: string, input: z.output<S>, signal: AbortSignal) => Promise<R>,
) {
  return defineModelOperation({
    schema,
    inject: ['typeorm'],
    execute(input, { caller, signal }: ModelCall<Identity>, { typeorm }) {
      if (!caller?.userId) throw new ResumeError('unauthorized', '请先登录')
      return run(
        new ResumeStore(typeorm, caller.expectedResumeId),
        caller.userId,
        input as z.output<S>,
        signal ?? new AbortController().signal,
      )
    },
  })
}
const model = defineModel('resumes', {
  read: owner(empty, (store, id, _, signal) => store.read(id, signal)),
  save: owner(saveInput, (store, id, input, signal) => store.save(id, input.expectedRevision, input.document, signal)),
  delete: owner(deleteInput, (store, id, input, signal) => store.delete(id, input.expectedRevision, signal)),
  createShare: owner(resumeShareCommandSchema, (store, id, input, signal) =>
    store.createShare(id, input.expectedRevision, input.days, input.note, signal, input.theme),
  ),
  listShares: owner(listInput, (store, id, input, signal) => store.listShares(id, input.page, signal)),
  revoke: owner(byId, (store, id, input, signal) => store.revokeShare(id, input.id, signal)),
  revokeAll: owner(empty, (store, id, _, signal) => store.revokeAll(id, signal)),
  readShare: defineModelOperation({
    schema: byCode,
    inject: ['typeorm'],
    execute({ code }, { signal }: ModelCall<Identity>, { typeorm }) {
      return new ResumeStore(typeorm).readShare(code, signal ?? new AbortController().signal)
    },
  }),
})
declare module '@ainess/model' {
  interface ModelTypes {
    resumes: InferModel<typeof model>
  }
}
export default model
